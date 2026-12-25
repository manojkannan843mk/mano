import { GoogleGenAI } from '@google/genai';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  category?: 'safe' | 'profanity' | 'harassment' | 'hate' | 'spam' | 'betting' | 'unsafe';
  source: 'ai' | 'rules';
}

const BLOCKED_TERMS = [
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'dick',
  'pussy',
  'cunt',
  'retard',
  'faggot',
  'nigger',
  'kys',
  'kill yourself',
  'chutiya',
  'madarchod',
  'behenchod',
  'bhosdike',
  'harami',
];

const SPAM_OR_BETTING_PATTERNS: Array<{ pattern: RegExp; category: ModerationResult['category']; reason: string }> = [
  {
    pattern: /(https?:\/\/|www\.)\S+/i,
    category: 'spam',
    reason: 'External links are not allowed in live fan chat.',
  },
  {
    pattern: /(.)\1{7,}/i,
    category: 'spam',
    reason: 'Please avoid repeating the same character excessively.',
  },
  {
    pattern: /\b(fixed match|guaranteed win|real money betting|telegram channel|dm for tips|crypto giveaway|whatsapp \+?\d+)\b/i,
    category: 'betting',
    reason: 'Betting promotions and spam offers are not allowed in Krikbuzz Live.',
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function runRuleBasedModeration(text: string): ModerationResult {
  const normalized = text.toLowerCase().trim();

  if (normalized.length < 2) {
    return {
      allowed: false,
      category: 'spam',
      reason: 'Write at least 2 characters before sending.',
      source: 'rules',
    };
  }

  for (const term of BLOCKED_TERMS) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(term)}([^a-z0-9]|$)`, 'i');
    if (re.test(normalized)) {
      return {
        allowed: false,
        category: 'profanity',
        reason: 'Message blocked for inappropriate language. Please keep fan chat respectful.',
        source: 'rules',
      };
    }
  }

  for (const rule of SPAM_OR_BETTING_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return {
        allowed: false,
        category: rule.category,
        reason: rule.reason,
        source: 'rules',
      };
    }
  }

  // Excessive ALL-CAPS shouting for long messages
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 16) {
    const upperRatio = text.replace(/[^A-Z]/g, '').length / letters.length;
    if (upperRatio > 0.85) {
      return {
        allowed: false,
        category: 'spam',
        reason: 'Please avoid sending long messages in all caps.',
        source: 'rules',
      };
    }
  }

  return { allowed: true, category: 'safe', source: 'rules' };
}

let cachedModClient: GoogleGenAI | null = null;

function getModerationClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) return null;
  if (!cachedModClient) {
    cachedModClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedModClient;
}

export async function moderateFanChatMessage(text: string): Promise<ModerationResult> {
  // Fast deterministic pre-filter first (0ms latency, catches obvious slurs/spam/links)
  const local = runRuleBasedModeration(text);
  if (!local.allowed) {
    return local;
  }

  // Layer 2: Gemini API moderation (short timeout, graceful fallback to local rules if quota/transient error)
  const ai = getModerationClient();
  if (!ai) {
    return local;
  }

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('moderation_timeout')), 4500),
    );
    const aiPromise = ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are Krikbuzz Live's cricket fan-chat content moderator.
Evaluate whether the fan message is safe for a family-friendly sports chat.
Allow normal cricket banter, friendly rivalry, excitement, predictions, and emojis.
Block ONLY genuinely inappropriate messages: profanity, hate speech, personal harassment/threats, slurs, real-money betting/scams, or spam.
Respond strictly as JSON.`,
      input: `Fan message to moderate:\n"""${text.slice(0, 280)}"""`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            allowed: { type: 'boolean' },
            category: {
              type: 'string',
              enum: ['safe', 'profanity', 'harassment', 'hate', 'spam', 'betting', 'unsafe'],
            },
            reason: {
              type: 'string',
              description: 'Short polite explanation if blocked, empty string if allowed.',
            },
          },
          required: ['allowed', 'category', 'reason'],
        },
      },
    });

    const interaction = await Promise.race([aiPromise, timeoutPromise]);
    const raw = interaction.output_text?.trim();
    if (!raw) return local;

    const parsed = JSON.parse(raw) as {
      allowed?: boolean;
      category?: ModerationResult['category'];
      reason?: string;
    };

    if (parsed.allowed === false) {
      return {
        allowed: false,
        category: parsed.category ?? 'unsafe',
        reason:
          typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
            ? parsed.reason.trim().slice(0, 180)
            : 'Message flagged by AI moderation. Please keep chat respectful.',
        source: 'ai',
      };
    }

    return { allowed: true, category: 'safe', source: 'ai' };
  } catch {
    // Keep live chat responsive if Gemini quota is momentarily rate-limited (local filter already ran)
    return local;
  }
}
