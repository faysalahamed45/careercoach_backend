import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { connectDB } from './db.js';
import { issueToken, requireAuth } from './auth.js';
import { User } from './models/User.js';
import { Onboarding } from './models/Onboarding.js';
import { Insight } from './models/Insight.js';
import { Document } from './models/Document.js';
import { ATSReport } from './models/ATSReport.js';
import { JobMatch } from './models/JobMatch.js';
import { InterviewQuiz } from './models/InterviewQuiz.js';
import { Skill } from './models/Skill.js';
import {
  generateInsightsFromProfile,
  generateCoverLetter,
  generateResume,
  generateJobMatch,
  generateAtsReport,
  generateInterviewQuiz,
  generateResumeMarkdown,
  improveResumeText,
} from './ai/gemini.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;
const ORIGIN = process.env.WEB_ORIGIN || 'http://localhost:5173';

// Middleware
app.use(express.json());
app.use(
  cors({
    origin: ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

/* Auth */

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email, password are required' });
    }

    const existingUser = await User.findOne({ email: String(email).toLowerCase().trim() }).lean();
    if (existingUser) return res.status(409).json({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(String(password), 10);
    await User.create({
      name: String(name).trim(),
      email: String(email).toLowerCase().trim(),
      passwordHash,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email & password required' });

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const isPasswordValid = await bcrypt.compare(String(password), user.passwordHash);
    if (!isPasswordValid) return res.status(401).json({ error: 'Invalid credentials' });

    const token = issueToken(user._id.toString());
    res.json({ token, user: { id: user._id.toString(), name: user.name, email: user.email } });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id).select('name email').lean();
  if (!user) return res.status(404).json({ error: 'Not found' });
  res.json({ user: { id: user._id.toString(), name: user.name, email: user.email } });
});

/* Onboarding & Insights  */

app.get('/api/onboarding/status', requireAuth, async (req, res) => {
  const onboardingDoc = await Onboarding.findOne({ userId: req.user.id }).lean();
  res.json({ isOnboarded: !!onboardingDoc });
});

app.post('/api/onboarding', requireAuth, async (req, res) => {
  try {
    const { industry, jobRole, experience, skills, bio } = req.body || {};
    if (!industry || !jobRole) {
      return res.status(400).json({ error: 'industry and jobRole are required' });
    }

    const profile = {
      industry: String(industry).trim(),
      jobRole: String(jobRole).trim(),
      experience: Number(experience) || 0,
      skills: Array.isArray(skills)
        ? skills.map((skill) => String(skill).trim()).filter(Boolean)
        : String(skills || '')
            .split(',')
            .map((skill) => skill.trim())
            .filter(Boolean),
      bio: String(bio || '').trim(),
    };

    await Onboarding.findOneAndUpdate(
      { userId: req.user.id },
      { $set: { ...profile, userId: req.user.id } },
      { upsert: true },
    );

    const insightsPayload = await generateInsightsFromProfile(profile);

    await Insight.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          ...insightsPayload,
          userId: req.user.id,
          source: 'gemini',
          updatedAt: new Date(insightsPayload.updatedAt || Date.now()),
        },
      },
      { upsert: true },
    );

    res.json({ ok: true, generated: true });
  } catch (error) {
    console.error('Onboarding/AI error:', error);
    res.status(500).json({ error: 'Failed to save or generate insights' });
  }
});

app.get('/api/insights', requireAuth, async (req, res) => {
  try {
    const insight = await Insight.findOne({ userId: req.user.id }).lean();
    if (!insight) return res.status(404).json({ error: 'No insights yet. Complete onboarding.' });
    res.json(insight);
  } catch (error) {
    console.error('Insights fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

/*  Documents  */

app.get('/api/documents', requireAuth, async (req, res) => {
  try {
    const { type } = req.query || {};
    const findQuery = { userId: req.user.id };
    if (type) findQuery.type = type;

    const documents = await Document.find(findQuery)
      .sort({ createdAt: -1 })
      .select('_id type title createdAt updatedAt');

    res.json(documents);
  } catch (error) {
    console.error('Documents list error:', error);
    res.status(500).json({ error: 'Failed to list documents' });
  }
});

app.get('/api/documents/:id', requireAuth, async (req, res) => {
  try {
    const document = await Document.findOne({ _id: req.params.id, userId: req.user.id });
    if (!document) return res.status(404).json({ error: 'Not found' });
    res.json(document);
  } catch (error) {
    console.error('Document fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch document' });
  }
});

app.delete('/api/documents/:id', requireAuth, async (req, res) => {
  try {
    const deletedDocument = await Document.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!deletedDocument) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Document delete error:', error);
    res.status(500).json({ error: 'Failed to delete document' });
  }
});

/*  AI Endpoints  */

app.post('/api/ai/cover-letter', requireAuth, async (req, res) => {
  try {
    const { company, jobTitle, jobDescription } = req.body || {};
    const user = await User.findById(req.user.id).select('name email').lean();
    const onboardingProfile =
      (await Onboarding.findOne({ userId: req.user.id }).lean()) || {};

    if (!user) return res.status(400).json({ error: 'User not found' });
    if (!company || !jobTitle || !jobDescription) {
      return res
        .status(400)
        .json({ error: 'company, jobTitle and jobDescription are required' });
    }

    const content = await generateCoverLetter({
      user,
      profile: onboardingProfile,
      job: { company, jobTitle, jobDescription },
    });

    const title = `${jobTitle} @ ${company}`;
    const createdDocument = await Document.create({
      userId: req.user.id,
      type: 'coverLetter',
      title,
      content,
      meta: { company, jobTitle },
    });

    res.json({ ok: true, id: createdDocument._id, content });
  } catch (error) {
    console.error('Cover letter error:', error);
    res.status(500).json({ error: 'Failed to generate cover letter' });
  }
});

app.post('/api/ai/resume', requireAuth, async (_req, res) => {
  try {
    const user = await User.findById(res.req.user.id).select('name email').lean();
    const onboardingProfile =
      (await Onboarding.findOne({ userId: res.req.user.id }).lean()) || {};
    if (!user) return res.status(400).json({ error: 'User not found' });

    const content = await generateResume({ user, profile: onboardingProfile });
    const createdDocument = await Document.create({
      userId: res.req.user.id,
      type: 'resume',
      title: `Resume - ${user.name}`,
      content,
    });

    res.json({ ok: true, id: createdDocument._id, content });
  } catch (error) {
    console.error('Resume error:', error);
    res.status(500).json({ error: 'Failed to generate resume' });
  }
});

/*  Job Matching  */

app.get('/api/job-matching', requireAuth, async (req, res) => {
  const latestMatch = await JobMatch.findOne({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .lean();
  if (!latestMatch) return res.status(404).json({ error: 'No job match yet' });
  res.json(latestMatch);
});

app.post('/api/job-matching/evaluate', requireAuth, async (req, res) => {
  try {
    const { answers } = req.body || {};
    if (!Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ error: 'answers array required' });
    }

    const user = await User.findById(req.user.id).select('name email').lean();
    if (!user) return res.status(400).json({ error: 'User not found' });

    const result = await generateJobMatch({ user, answers });
    const savedEvaluation = await JobMatch.create({ userId: req.user.id, answers, result });

    res.json(savedEvaluation);
  } catch (error) {
    console.error('JobMatching error:', error);
    res.status(500).json({ error: 'Failed to generate job match' });
  }
});

app.get('/api/job-matching/history', requireAuth, async (req, res) => {
  const historyList = await JobMatch.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();
  res.json(historyList);
});

/*  ATS  */

app.get('/api/ats', requireAuth, async (req, res) => {
  const latestReport = await ATSReport.findOne({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .lean();
  if (!latestReport) return res.status(404).json({ error: 'No ATS report yet' });
  res.json(latestReport);
});

app.post('/api/ats/evaluate', requireAuth, async (req, res) => {
  try {
    const { jobTitle, jobDescription, cvText } = req.body || {};
    if (!jobDescription || !cvText) {
      return res.status(400).json({ error: 'jobDescription and cvText are required' });
    }

    const user = await User.findById(req.user.id).select('name email').lean();
    if (!user) return res.status(400).json({ error: 'User not found' });

    const result = await generateAtsReport({ user, jobDescription, cvText, jobTitle });

    const savedReport = await ATSReport.create({
      userId: req.user.id,
      result,
      meta: { jobTitle: jobTitle || '', jdChars: jobDescription.length, cvChars: cvText.length },
    });

    res.json(savedReport);
  } catch (error) {
    console.error('ATS error:', error);
    res.status(500).json({ error: 'Failed to evaluate ATS score' });
  }
});

app.get('/api/ats/history', requireAuth, async (req, res) => {
  const historyList = await ATSReport.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();
  res.json(historyList);
});

/*  Interview  */

app.post('/api/interview/quiz/start', requireAuth, async (req, res) => {
  try {
    const onboardingProfile = await Onboarding.findOne({ userId: req.user.id }).lean();
    const profile =
      onboardingProfile || { industry: 'General', jobRole: 'Generalist', years: 0, skills: [] };

    const questions = await generateInterviewQuiz({ profile });
    const savedQuiz = await InterviewQuiz.create({ userId: req.user.id, questions });

    res.json({
      id: savedQuiz._id.toString(),
      createdAt: savedQuiz.createdAt,
      questions: savedQuiz.questions.map(({ question, options }) => ({ question, options })),
    });
  } catch (error) {
    console.error('Interview start error:', error);
    res.status(500).json({ error: 'Failed to start quiz' });
  }
});

app.post('/api/interview/quiz/submit', requireAuth, async (req, res) => {
  try {
    const { quizId, answers } = req.body || {};
    if (!quizId || !Array.isArray(answers)) {
      return res.status(400).json({ error: 'quizId and answers[] required' });
    }

    const quizDoc = await InterviewQuiz.findOne({ _id: quizId, userId: req.user.id });
    if (!quizDoc) return res.status(404).json({ error: 'Quiz not found' });
    if (quizDoc.answers?.length) return res.status(400).json({ error: 'Quiz already submitted' });

    const pickedAnswers = answers.slice(0, quizDoc.questions.length).map(Number);
    let score = 0;

    const review = quizDoc.questions.map((questionItem, index) => {
      const userIndex = pickedAnswers[index];
      const isCorrect = questionItem.correctIndex === userIndex;
      if (isCorrect) score++;
      return {
        question: questionItem.question,
        options: questionItem.options,
        userIndex,
        correctIndex: questionItem.correctIndex,
        explanation: questionItem.explanation,
        tips: questionItem.tips,
      };
    });

    const percent = Math.round((score / quizDoc.questions.length) * 100);

    quizDoc.answers = pickedAnswers;
    quizDoc.score = score;
    quizDoc.percent = percent;
    await quizDoc.save();

    res.json({ id: quizDoc._id.toString(), createdAt: quizDoc.createdAt, score, percent, review });
  } catch (error) {
    console.error('Interview submit error:', error);
    res.status(500).json({ error: 'Failed to submit quiz' });
  }
});

app.get('/api/interview/summary', requireAuth, async (req, res) => {
  const quizList = await InterviewQuiz.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  const totalQuizzes = quizList.length;
  const totalQuestions = quizList.reduce(
    (total, quizItem) => total + (quizItem.questions?.length || 0),
    0,
  );
  const avgPercent = totalQuizzes
    ? Math.round(quizList.reduce((total, quizItem) => total + (quizItem.percent || 0), 0) / totalQuizzes)
    : 0;

  const latestPercent = quizList[0]?.percent ?? 0;
  const trend = quizList.map((quizItem) => ({ x: quizItem.createdAt, y: quizItem.percent }));

  res.json({
    totalQuizzes,
    totalQuestions,
    avgPercent,
    latestPercent,
    recent: quizList.map((quizItem) => ({
      id: quizItem._id.toString(),
      createdAt: quizItem.createdAt,
      percent: quizItem.percent,
    })),
    trend,
  });
});

app.get('/api/interview/quiz/:id', requireAuth, async (req, res) => {
  const quizDoc = await InterviewQuiz.findOne({ _id: req.params.id, userId: req.user.id }).lean();
  if (!quizDoc) return res.status(404).json({ error: 'Not found' });

  const review = quizDoc.questions.map((questionItem, index) => ({
    question: questionItem.question,
    options: questionItem.options,
    userIndex: quizDoc.answers[index],
    correctIndex: questionItem.correctIndex,
    explanation: questionItem.explanation,
    tips: questionItem.tips,
  }));

  res.json({
    id: quizDoc._id.toString(),
    createdAt: quizDoc.createdAt,
    score: quizDoc.score,
    percent: quizDoc.percent,
    review,
  });
});

/*  Resume Generate/Improve   */

app.get('/api/onboarding/profile', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('name email').lean();
    const onboardingProfile = await Onboarding.findOne({ userId: req.user.id }).lean();

    res.json({
      name: user?.name || '',
      email: user?.email || '',
      ...(onboardingProfile || {}),
    });
  } catch (error) {
    console.error('Onboarding profile fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/resume/generate', requireAuth, async (req, res) => {
  try {
    const { jobDescription = '' } = req.body || {};
    const user = await User.findById(req.user.id).select('name email').lean();
    const onboardingProfile =
      (await Onboarding.findOne({ userId: req.user.id }).lean()) || {};

    const { markdown } = await generateResumeMarkdown({
      user,
      profile: onboardingProfile,
      jobDescription,
    });
    res.json({ markdown });
  } catch (error) {
    console.error('Resume generate error:', error);
    res.status(500).json({ error: 'Failed to generate resume' });
  }
});

app.post('/api/ai/improve', requireAuth, async (req, res) => {
  try {
    const { text = '', section = 'general', tone = 'professional' } = req.body || {};
    const onboardingProfile = await Onboarding.findOne({ userId: req.user.id }).lean();

    const improvedText = await improveResumeText({
      text,
      section,
      tone,
      industry: onboardingProfile?.industry || 'General',
    });

    res.json(improvedText);
  } catch (error) {
    console.error('AI improve error:', error);
    res.status(500).json({ error: 'Failed to improve text' });
  }
});

app.put('/api/resume', requireAuth, async (req, res) => {
  try {
    const { title, markdown, meta = {}, sections = {} } = req.body || {};
    if (!markdown) return res.status(400).json({ error: 'markdown is required' });

    const now = new Date();

    await Document.findOneAndUpdate(
      { userId: req.user.id, type: 'resume' },
      {
        $set: {
          userId: req.user.id,
          type: 'resume',
          title: title || `Resume - ${now.toISOString().slice(0, 10)}`,
          content: markdown,
          meta,
          sections,
          updatedAt: now,
        },
      },
      { upsert: true },
    );

    res.json({ ok: true });
  } catch (error) {
    console.error('Resume save error:', error);
    res.status(500).json({ error: 'Failed to save resume' });
  }
});

app.get('/api/resume', requireAuth, async (req, res) => {
  try {
    const resumeDoc = await Document.findOne({ userId: req.user.id, type: 'resume' })
      .select('_id title content meta sections updatedAt')
      .lean();

    if (!resumeDoc) return res.status(404).json({ error: 'No resume found' });

    res.json({
      id: resumeDoc._id.toString(),
      title: resumeDoc.title,
      markdown: resumeDoc.content,
      meta: resumeDoc.meta || {},
      sections: resumeDoc.sections || {},
      updatedAt: resumeDoc.updatedAt,
    });
  } catch (error) {
    console.error('Resume fetch error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

/*  Skills  */

app.get('/api/skills', requireAuth, async (req, res) => {
  const skillsList = await Skill.find({ userId: req.user.id }).sort({ createdAt: -1 }).lean();
  res.json(skillsList);
});

app.post('/api/skills', requireAuth, async (req, res) => {
  const { name, category, level, notes, target } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name is required' });

  const createdSkill = await Skill.create({
    userId: req.user.id,
    name: String(name).trim(),
    category: String(category || 'General').trim(),
    level: Math.max(0, Math.min(100, Number(level ?? 20))),
    target: Math.max(0, Math.min(100, Number(target ?? 80))),
    notes: String(notes || ''),
    lastPracticedAt: null,
  });

  res.json(createdSkill);
});

app.put('/api/skills/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { name, category, level, notes, target } = req.body || {};

  const updatedSkill = await Skill.findOneAndUpdate(
    { _id: id, userId: req.user.id },
    {
      ...(name !== undefined ? { name: String(name).trim() } : {}),
      ...(category !== undefined ? { category: String(category).trim() } : {}),
      ...(level !== undefined ? { level: Math.max(0, Math.min(100, Number(level))) } : {}),
      ...(target !== undefined ? { target: Math.max(0, Math.min(100, Number(target))) } : {}),
      ...(notes !== undefined ? { notes: String(notes) } : {}),
    },
    { new: true },
  );

  if (!updatedSkill) return res.status(404).json({ error: 'Not found' });
  res.json(updatedSkill);
});

app.patch('/api/skills/:id/tick', requireAuth, async (req, res) => {
  const { id } = req.params;
  const delta = Math.max(-100, Math.min(100, Number(req.body?.delta ?? 5)));

  const skillDoc = await Skill.findOne({ _id: id, userId: req.user.id });
  if (!skillDoc) return res.status(404).json({ error: 'Not found' });

  skillDoc.level = Math.max(0, Math.min(100, (skillDoc.level ?? 0) + delta));
  skillDoc.lastPracticedAt = new Date();
  await skillDoc.save();

  res.json(skillDoc);
});

app.delete('/api/skills/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const deletionResult = await Skill.deleteOne({ _id: id, userId: req.user.id });

  if (!deletionResult.deletedCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Server error' });
});

(async () => {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`API listening on http://localhost:${PORT}`);
      console.log(`CORS origin: ${ORIGIN}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
})();
