import { GoogleGenerativeAI } from '@google/generative-ai';
import dotenv from 'dotenv';
import { RoleCatalog } from '../models/RoleCatalog.js';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const preferredModelId = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

const MODEL_CANDIDATES = [
  preferredModelId,
  'gemini-2.0-flash',
  'gemini-2.0-flash-exp',
  'gemini-1.5-flash-002',
  'gemini-1.5-flash-latest',
  'gemini-1.5-pro-002',
  'gemini-1.0-pro',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
  'gemini-1.5-pro',
].filter(Boolean);

let geminiModel = null;
let activeModelId = null;

async function tryInitializeModel() {
  if (!GEMINI_API_KEY) return;

  const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

  for (const modelId of MODEL_CANDIDATES) {
    try {
      const model = genAI.getGenerativeModel({ model: modelId });
      await model.generateContent('ping');
      geminiModel = model;
      activeModelId = modelId;
      console.log(`Gemini model ready: ${modelId}`);
      return;
    } catch (error) {
      const info = `${error?.status || ''} ${error?.statusText || error?.message || ''}`.trim();
      console.warn(`Model not available: ${modelId} — ${info}`);
    }
  }
  console.warn('No Gemini model available. AI will use demo fallbacks.');
}

async function ensureModel() {
  if (geminiModel || !GEMINI_API_KEY) return;

  const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
  for (const modelId of MODEL_CANDIDATES) {
    try {
      const model = genAI.getGenerativeModel({ model: modelId });
      await model.generateContent('ping');
      geminiModel = model;
      activeModelId = modelId;
      console.log(`Gemini model ready (late): ${modelId}`);
      break;
    } catch {
      // 
    }
  }
}

if (GEMINI_API_KEY) {
  tryInitializeModel();
} else {
  console.warn('GEMINI_API_KEY not set — AI fallbacks will be used.');
}

function parseJsonLenient(text) {
  try {
    const fencedBlock = text.match(/```json([\s\S]*?)```/i);
    const body = fencedBlock ? fencedBlock[1] : text;
    return JSON.parse(body);
  } catch {
    return null;
  }
}

// Insights (existing)

export async function generateInsightsFromProfile(profile) {
  await ensureModel();

  if (!geminiModel) {
    return {
      updatedAt: new Date().toISOString(),
      marketOutlook: 'Positive',
      growthPercent: 5.5,
      demandLevel: 'High',
      topSkills: profile.skills?.slice(0, 6) || ['React', 'Node.js', 'MongoDB'],
      salaryRanges: [
        { role: profile.jobRole || 'Role', min: 70, median: 110, max: 165 },
        { role: 'Data Scientist', min: 85, median: 140, max: 180 },
      ],
      keyTrends: [profile.industry || 'Cloud Computing', 'AI/ML', 'DevOps'],
      recommendedSkills: [...(profile.skills || []), 'Cloud', 'Security'].slice(0, 8),
    };
  }

  const prompt = `
Return ONLY JSON for industry insights. Schema:
{
  "updatedAt": string,
  "marketOutlook": "Positive"|"Neutral"|"Negative",
  "growthPercent": number,
  "demandLevel": "High"|"Medium"|"Low",
  "topSkills": string[],
  "salaryRanges": [{"role": string, "min": number, "median": number, "max": number}],
  "keyTrends": string[],
  "recommendedSkills": string[]
}
Profile: ${JSON.stringify(profile)}
`.trim();

  try {
    const genResult = await geminiModel.generateContent(prompt);
    const responseText = genResult.response.text();
    const parsedJson = parseJsonLenient(responseText);
    if (!parsedJson) throw new Error('Gemini returned non-JSON');
    return parsedJson;
  } catch (error) {
    console.warn(
      `Gemini error on ${activeModelId || 'unknown'}:`,
      error?.status || '',
      error?.statusText || error?.message || '',
    );
    return {
      updatedAt: new Date().toISOString(),
      marketOutlook: 'Neutral',
      growthPercent: 3.2,
      demandLevel: 'Medium',
      topSkills: profile.skills?.slice(0, 6) || ['Problem Solving', 'Communication'],
      salaryRanges: [{ role: profile.jobRole || 'Role', min: 60, median: 95, max: 140 }],
      keyTrends: [profile.industry || 'Automation', 'AI/ML'],
      recommendedSkills: [...(profile.skills || []), 'Data Analysis'].slice(0, 8),
    };
  }
}

// Job Matching
export async function generateJobMatch({ user, answers }) {
  await ensureModel();

  const answerEntries = Array.isArray(answers) ? answers : [];
  const answerTextParts = [];
  const selectedDomainIds = new Set();
  const customTags = new Set();

  for (const answerItem of answerEntries) {
    const { question, value, meta } = answerItem || {};

    if (typeof value === 'string' || typeof value === 'number') {
      answerTextParts.push(String(value));
    } else if (Array.isArray(value)) {
      answerTextParts.push(value.join(' '));
    } else if (value && typeof value === 'object') {
      if (Array.isArray(value.selectedDomains)) {
        value.selectedDomains.forEach((domainId) => selectedDomainIds.add(String(domainId)));
      }
      if (Array.isArray(value.customTags)) {
        value.customTags.forEach((tag) => customTags.add(String(tag)));
      }
      answerTextParts.push(JSON.stringify(value));
    }

    if (question) answerTextParts.push(String(question));
    if (meta) answerTextParts.push(JSON.stringify(meta));
  }

  const answerText = answerTextParts.join(' ').toLowerCase();

  let candidateRoles = [];
  try {
    const selectedDomainIdArray = [...selectedDomainIds];
    const mongoQuery = selectedDomainIdArray.length
      ? { domainIds: { $in: selectedDomainIdArray } }
      : {};
    const rolesFromDb = await RoleCatalog.find(mongoQuery).lean();

    const customTagArray = [...customTags].map((tag) => tag.toLowerCase());
    const customTagRegexes = customTagArray.map(
      (tag) => new RegExp(tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
    );

    candidateRoles = customTagRegexes.length
      ? rolesFromDb.filter((roleRow) => {
          const concatenatedFields = [
            roleRow.role,
            ...(roleRow.aliases || []),
            ...(roleRow.keywords || []),
            ...(roleRow.skills || []),
            roleRow.description || '',
          ]
            .join(' ')
            .toLowerCase();
          return customTagRegexes.some((regex) => regex.test(concatenatedFields));
        })
      : rolesFromDb;

    if (!candidateRoles.length) candidateRoles = rolesFromDb;
  } catch {
    candidateRoles = [];
  }

  const scoredCandidates = candidateRoles.map((roleRow) => {
    const tokenBag =
      [
        roleRow.role,
        ...(roleRow.aliases || []),
        ...(roleRow.keywords || []),
        ...(roleRow.skills || []),
        roleRow.description || '',
      ]
        .join(' ')
        .toLowerCase()
        .match(/[a-z0-9#+.]+/g) || [];

    const uniqueTokens = Array.from(new Set(tokenBag)).slice(0, 200);
    const tokenHits = uniqueTokens.reduce(
      (count, token) => (answerText.includes(token) ? count + 1 : count),
      0,
    );
    const domainBoost = roleRow.domainIds?.some((id) => selectedDomainIds.has(String(id))) ? 2 : 0;

    return {
      role: roleRow.role,
      skills: roleRow.skills || [],
      aliases: roleRow.aliases || [],
      domainIds: roleRow.domainIds || [],
      hitCount: tokenHits + domainBoost,
    };
  });

  if (scoredCandidates.length) {
    scoredCandidates.sort((a, b) => b.hitCount - a.hitCount);

    const bestCandidate = scoredCandidates[0];
    const maxHits = Math.max(1, bestCandidate.hitCount);
    const fitScore = Math.min(95, Math.max(60, 60 + maxHits * 5));
    const topRoles = scoredCandidates.slice(1, 5).map((candidate) => candidate.role);

    return {
      title: bestCandidate.role,
      fitScore,
      rationale: [
        `Matched ${bestCandidate.hitCount} signals from your answers.`,
        bestCandidate.domainIds?.length
          ? `Aligned with your selected domains: ${bestCandidate.domainIds.join(', ')}`
          : 'Based on your answer keywords.',
      ],
      topRoles,
      topSkills: bestCandidate.skills.slice(0, 10),
      learningPlan: [
        'Build a focused portfolio project that demonstrates the core skills for this role.',
        'Complete one credible course/certification aligned to the top skills.',
        'Update your resume bullets with metrics that reflect these skills.',
      ],
    };
  }

  if (geminiModel) {
    const prompt = `
You are a career coach. Recommend ONE best-fit job title for the user based ONLY on their quiz answers.
Do NOT use any profile data. Infer interests, strengths, and preferences from answers alone.

Return ONLY JSON with this exact schema:
{
  "title": string,
  "fitScore": number,
  "rationale": string[],
  "topRoles": string[],
  "topSkills": string[],
  "learningPlan": string[]
}

Answers:
${answerText}
`.trim();

    try {
      const llmOutput = await geminiModel.generateContent(prompt);
      const responseText = llmOutput.response.text();
      const parsedJson = parseJsonLenient(responseText);

      if (parsedJson) {
        return {
          title: String(parsedJson.title || 'Specialist'),
          fitScore: Number.isFinite(parsedJson.fitScore) ? Number(parsedJson.fitScore) : 70,
          rationale: Array.isArray(parsedJson.rationale)
            ? parsedJson.rationale.slice(0, 6).map(String)
            : [],
          topRoles: Array.isArray(parsedJson.topRoles)
            ? parsedJson.topRoles.slice(0, 6).map(String)
            : [],
          topSkills: Array.isArray(parsedJson.topSkills)
            ? parsedJson.topSkills.slice(0, 10).map(String)
            : [],
          learningPlan: Array.isArray(parsedJson.learningPlan)
            ? parsedJson.learningPlan.slice(0, 6).map(String)
            : [],
        };
      }
    } catch (error) {
      console.warn('Gemini jobmatch answers-only fail:', error?.message || error);
    }
  }

  return {
    title: 'Specialist',
    fitScore: 68,
    rationale: ['Fallback after DB/model unavailability', 'Based purely on your answers'],
    topRoles: [],
    topSkills: [],
    learningPlan: [
      'Create one small project',
      'Take one focused course',
      'Refine resume bullets with metrics',
    ],
  };
}

// Cover Letter / Resume generators

export async function generateCoverLetter({ user, profile, job }) {
  await ensureModel();

  if (!geminiModel) {
    const greeting = user?.name ? `Hi ${user.name},` : 'Hello,';
    const role = job?.jobTitle || 'the role';
    const company = job?.company || 'your company';

    return [
      `# Cover Letter`,
      ``,
      `${greeting}`,
      ``,
      `I’m excited to apply for **${role}** at **${company}**. I bring experience collaborating across teams,`,
      `shipping reliable features, and continuously improving code quality. My background includes building`,
      `applications with modern JavaScript tooling, API integration, testing, and performance tuning.`,
      ``,
      `I would welcome the chance to contribute immediately and grow with the team.`,
      `Thank you for your time and consideration.`,
      ``,
      `Best regards,`,
      `${user?.name || 'Your Name'}`,
    ].join('\n');
  }

  const prompt = `
Write a concise, ATS-friendly cover letter in Markdown.

User:
${JSON.stringify(user, null, 2)}

Profile (optional):
${JSON.stringify(profile || {}, null, 2)}

Job:
${JSON.stringify(job || {}, null, 2)}

Rules:
- 3–5 short paragraphs
- Tailor to the jobTitle and company
- Use measurable achievements and relevant skills
- Neutral, professional tone
- End with a clear call to action
`.trim();

  const genResult = await geminiModel.generateContent(prompt);
  return genResult.response.text();
}

export async function generateResume({ user, profile }) {
  await ensureModel();

  if (!geminiModel) {
    return '# Resume\n\n(Add GEMINI_API_KEY / supported model to enable AI output)';
  }

  const prompt = `
Create a concise Markdown resume for the user. Sections: Summary, Skills, Experience (2-3 bullets), Education, Projects (optional).

User:
${JSON.stringify(user, null, 2)}

Profile:
${JSON.stringify(profile, null, 2)}
`.trim();

  const genResult = await geminiModel.generateContent(prompt);
  return genResult.response.text();
}

// ATS Checker
export async function generateAtsReport({ user, jobDescription, cvText, jobTitle }) {
  await ensureModel();

  if (!geminiModel) {
    const jobDescriptionWords = new Set(
      String(jobDescription || '')
        .toLowerCase()
        .match(/[a-z0-9#+.]+/g) || [],
    );
    const resumeWords = new Set(
      String(cvText || '')
        .toLowerCase()
        .match(/[a-z0-9#+.]+/g) || [],
    );
    const overlappingWords = [...jobDescriptionWords].filter((word) => resumeWords.has(word));
    const missingKeywords = [...jobDescriptionWords]
      .filter((word) => !resumeWords.has(word))
      .slice(0, 25);
    const score = Math.max(
      20,
      Math.min(95, Math.round((overlappingWords.length / Math.max(1, jobDescriptionWords.size)) * 100)),
    );

    return {
      score,
      summary: `Heuristic match ~${score}% (fallback).`,
      keywordMatch: { present: overlappingWords.slice(0, 30), missing: missingKeywords },
      gaps: [
        'Add more role-specific keywords',
        'Quantify achievements with metrics',
        'Align skills section to job',
      ],
      improvements: [
        'Mirror key phrases from the JD in your Summary and Experience bullets.',
        'Convert duties to achievements: use STAR (Situation, Task, Action, Result).',
        'Place top 8–12 hard skills in a “Core Skills” section.',
      ],
      formatting: [
        'Use simple section headings (Summary, Skills, Experience, Education).',
        'Avoid tables, text boxes, headers/footers, images; use bullet points.',
        'Export as PDF; keep to 1 page if <8 yrs experience.',
      ],
      learning: [
        {
          skill: 'Keyword Research',
          resources: [{ title: 'Jobscan keyword guide', url: 'https://www.jobscan.co/blog/' }],
        },
        {
          skill: 'Metrics-driven bullets',
          resources: [{ title: 'Resume accomplishment verbs', url: 'https://careeronestop.org' }],
        },
      ],
    };
  }

  const prompt = `
You are an ATS assistant. Compare the Job Description and the Candidate CV.
Return ONLY JSON (no prose) in this exact schema:

{
  "score": number,                       // 0..100 overall ATS match
  "summary": string,                     // one-sentence summary
  "keywordMatch": { "present": string[], "missing": string[] },
  "gaps": string[],                      // gaps between JD and CV (skills, tools, experience)
  "improvements": string[],              // concrete resume edits
  "formatting": string[],                // ATS formatting tips
  "learning": [ { "skill": string, "resources": [ { "title": string, "url": string } ] } ]
}

Rules:
- Tailor suggestions to the jobTitle if provided: "${jobTitle || ''}".
- "missing" should be the most impactful, deduplicated keywords (max 25).
- Be specific in "improvements": point to sections and phrases to add/change.
- Resources: 1–3 per skill, reputable/free where possible.

JOB DESCRIPTION:
${jobDescription}

CV / RESUME:
${cvText}

User: ${JSON.stringify({ id: user._id, name: user.name, email: user.email })}
`.trim();

  try {
    const llmOutput = await geminiModel.generateContent(prompt);
    const responseText = llmOutput.response.text();
    const parsedJson = parseJsonLenient(responseText);
    if (!parsedJson) throw new Error('Gemini returned non-JSON for ATS');

    return {
      score: Number(parsedJson.score ?? 0),
      summary: String(parsedJson.summary || ''),
      keywordMatch: {
        present: Array.isArray(parsedJson.keywordMatch?.present)
          ? parsedJson.keywordMatch.present.slice(0, 60)
          : [],
        missing: Array.isArray(parsedJson.keywordMatch?.missing)
          ? parsedJson.keywordMatch.missing.slice(0, 30)
          : [],
      },
      gaps: Array.isArray(parsedJson.gaps) ? parsedJson.gaps.slice(0, 12) : [],
      improvements: Array.isArray(parsedJson.improvements) ? parsedJson.improvements.slice(0, 12) : [],
      formatting: Array.isArray(parsedJson.formatting) ? parsedJson.formatting.slice(0, 8) : [],
      learning: Array.isArray(parsedJson.learning) ? parsedJson.learning.slice(0, 8) : [],
    };
  } catch (error) {
    console.warn('Gemini ATS error:', error?.status || '', error?.statusText || error?.message || '');
    return {
      score: 55,
      summary: 'Partial match (fallback after AI error).',
      keywordMatch: { present: [], missing: [] },
      gaps: ['Align skills to job keywords'],
      improvements: ['Add job keywords to Summary and first bullet of each role'],
      formatting: ['Use simple bullets and headings'],
      learning: [],
    };
  }
}

// Interview Quiz (10 MCQs)
export async function generateInterviewQuiz({ profile }) {
  await ensureModel();

  if (!geminiModel) {
    const buildSampleQuestion = (index) => ({
      question: `Sample question ${index + 1}: Which option best matches ${profile?.jobRole || 'your role'}?`,
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctIndex: index % 4,
      explanation: 'Fallback explanation for the sample quiz item.',
      tips: ['Revise core concepts', 'Practice 2 mock questions on this topic'],
    });
    return Array.from({ length: 10 }, (_, index) => buildSampleQuestion(index));
  }

  const prompt = `
Create a 10-question multiple-choice interview quiz tailored to this candidate's profile.
Return ONLY JSON in this exact schema (no prose):

{
  "questions": [
    {
      "question": string,
      "options": [string, string, string, string],
      "correctIndex": 0|1|2|3,
      "explanation": string,
      "tips": [string, string, string]
    }
  ]
}

Constraints:
- Reflect the candidate's industry and job role.
- Explanations concise (1–2 sentences).
- Tips are concrete actions (max 3 per item).
- Options must be plausible; exactly one is correct.

Profile:
${JSON.stringify(profile)}
`.trim();

  try {
    const llmOutput = await geminiModel.generateContent(prompt);
    const responseText = llmOutput.response.text();
    const parsedJson = parseJsonLenient(responseText);

    if (!parsedJson || !Array.isArray(parsedJson.questions) || parsedJson.questions.length < 10) {
      throw new Error('Bad quiz JSON');
    }

    return parsedJson.questions.slice(0, 10).map((questionItem) => ({
      question: String(questionItem.question || '').trim(),
      options: (Array.isArray(questionItem.options) ? questionItem.options.slice(0, 4) : []).map(String),
      correctIndex: Number(questionItem.correctIndex ?? 0),
      explanation: String(questionItem.explanation || ''),
      tips: Array.isArray(questionItem.tips) ? questionItem.tips.slice(0, 3).map(String) : [],
    }));
  } catch (error) {
    console.warn(
      'Gemini InterviewQuiz error:',
      error?.status || '',
      error?.statusText || error?.message || '',
    );
    return Array.from({ length: 10 }, (_, index) => ({
      question: `Fallback Q${index + 1}: pick the best practice for ${profile?.jobRole || 'your role'}.`,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: index % 4,
      explanation: 'Fallback explanation.',
      tips: ['Review topic guide', 'Practice a coding kata', 'Summarize the concept in 3 bullets'],
    }));
  }
}

// Resume Markdown

export async function generateResumeMarkdown({ user, profile, jobDescription = '' }) {
  await ensureModel();

  if (!geminiModel) {
    return {
      markdown: `# ${user?.name || 'Your Name'}
${user?.email ? `[${user.email}]` : ''}

## Professional Summary
Results-driven professional with ${profile?.experience ?? 'X'} years in ${profile?.industry || 'your industry'}.

## Skills
- ${(profile?.skills || ['Skill A', 'Skill B', 'Skill C']).slice(0, 8).join(', ')}

## Experience
**${profile?.jobRole || 'Job Title'} · Company** — City (Year–Year)
- Quantified bullet using action verb and result

## Education
**Degree, School** — Year
`,
    };
  }

  const systemPrompt = `
You are an expert resume writer. Create a concise, ATS-friendly RESUME in MARKDOWN.
- Sections: Professional Summary, Skills, Experience (bullets), Education. Projects optional.
- Use quantified, impact-focused bullets.
- Keep headings plain (## ...). Do not include cover letter content.
Return ONLY the Markdown.`.trim();

  const userBlock = `
User:
${JSON.stringify({ id: user?._id, name: user?.name, email: user?.email }, null, 2)}

Profile:
${JSON.stringify(profile || {}, null, 2)}

Target Job Description:
${jobDescription || '(none)'}
`.trim();

  try {
    const llmOutput = await geminiModel.generateContent(`${systemPrompt}\n\n${userBlock}`);
    const markdown = llmOutput.response.text();
    return { markdown };
  } catch (error) {
    console.warn(
      'Gemini generateResumeMarkdown error:',
      error?.status || '',
      error?.statusText || error?.message || '',
    );
    return { markdown: '# Resume\n\n(Generation failed — please try again.)' };
  }
}

// Improve a text section
export async function improveResumeText({
  text = '',
  section = 'general',
  tone = 'professional',
  industry = 'General',
}) {
  await ensureModel();

  if (!geminiModel) {
    return { text: String(text).trim() };
  }

  const prompt = `
As an expert resume writer, improve the following ${section} description for a ${industry} professional.
Make it impactful, quantifiable, and aligned with industry standards.

Current content:
"""${text}"""

Requirements:
1) Use action verbs
2) Include metrics and results where possible
3) Highlight relevant technical skills
4) Keep it concise but specific
5) Focus on achievements over responsibilities
6) Use industry-specific keywords

Format: return a single paragraph. No headings, no explanations.
`.trim();

  try {
    const llmOutput = await geminiModel.generateContent(prompt);
    return { text: llmOutput.response.text().trim() };
  } catch (error) {
    console.warn('improveResumeText error:', error?.message || error);
    return { text };
  }
}
