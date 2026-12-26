/** Campaign identity, challenge links and browser-independent progress rules. */
export type ArcadeGame = 'proofreader' | 'proofreader-classic';
export type ArcadeMode = 'campaign' | 'classic' | 'practice';
export type Difficulty = 'standard' | 'expert';
export type RunStatus = 'ready' | 'playing' | 'paused' | 'won' | 'over';
export interface RunOptions {
  mode: ArcadeMode;
  difficulty: Difficulty;
  stage: number;
  seed: number;
}
export interface CampaignStage {
  name: string;
  lesson: string;
  goal: number;
  par: number;
  seed: number;
}
export const RULES_VERSION = 2;
/** Changed rules or maps mean a new version: new records, with the old ones kept beside them. */
export const rulesVersion = (game: ArcadeGame): number => (game === 'proofreader' ? 4 : 3);
export const CAMPAIGNS: Record<ArcadeGame, readonly CampaignStage[]> = {
  'proofreader-classic': [
    {
      name: 'Replication Fork',
      lesson: 'Two consoles, one in each arm. Shoot the substitutions before they reach you.',
      goal: 2,
      par: 90,
      seed: 2101,
    },
    {
      name: 'Cover Circuit',
      lesson: 'Stand in front of a cracked wall, let an insertion charge, and step aside.',
      goal: 2,
      par: 120,
      seed: 2102,
    },
    {
      name: 'Gap Chamber',
      lesson: 'A deletion opens its shutter to fire. Shoot it then, even across a gap.',
      goal: 2,
      par: 120,
      seed: 2103,
    },
    {
      name: 'Supply Run',
      lesson: 'Each packet opens the door marked with its partner: A with T, C with G. A pulse clears a whole repeat.',
      goal: 3,
      par: 150,
      seed: 2104,
    },
    {
      name: 'Signal Lock',
      lesson: 'The lights are out. Every console brings some back, and a shot wakes whoever hears it.',
      goal: 3,
      par: 150,
      seed: 2105,
    },
    {
      name: 'Fidelity Core',
      lesson: 'The guardian opens after each attack. Fire then, and let it charge into a wall.',
      goal: 1,
      par: 120,
      seed: 2106,
    },
  ],
  proofreader: [
    {
      name: 'Replication Fork',
      lesson: 'Bring out the bridge in the right arm, then climb round to the helicase.',
      goal: 3,
      par: 180,
      seed: 2101,
    },
    {
      name: 'Cover Circuit',
      lesson: 'The low walls rise and sink. Move between them, up and round the ring.',
      goal: 2,
      par: 210,
      seed: 2102,
    },
    {
      name: 'Gap Chamber',
      lesson: 'Three floors round a reactor. Each relay wakes the next launch pad.',
      goal: 3,
      par: 210,
      seed: 2103,
    },
    {
      name: 'Supply Run',
      lesson: 'Four packets among tall shelves. Each one you take moves the crates.',
      goal: 4,
      par: 240,
      seed: 2104,
    },
    {
      name: 'Signal Lock',
      lesson: 'A beam sweeps the terraces. Cross the open while it looks away.',
      goal: 3,
      par: 240,
      seed: 2105,
    },
    {
      name: 'Fidelity Core',
      lesson: 'Turn off a shield, fire at the guardian, and jump its waves.',
      goal: 3,
      par: 240,
      seed: 2106,
    },
  ],
};

export function parseRunOptions(
  game: ArcadeGame,
  query: string,
  unlocked = 1,
  fallbackSeed = 1
): RunOptions {
  unlocked = Number.isFinite(unlocked) ? Math.max(1, Math.min(6, Math.trunc(unlocked))) : 1;
  const params = new URLSearchParams(query);
  const rawMode = params.get('mode');
  const modes: ArcadeMode[] = ['campaign', 'classic', 'practice'];
  const mode = modes.includes(rawMode as ArcadeMode)
    ? (rawMode as ArcadeMode)
    : params.has('seed')
      ? 'classic'
      : 'campaign';
  const stage = Math.max(
    1,
    Math.min(6, Number.parseInt(params.get('stage') ?? String(unlocked), 10) || 1)
  );
  const permittedStage = mode === 'campaign' ? Math.min(stage, unlocked) : stage;
  const rawSeed = params.get('seed');
  const validSeed = rawSeed !== null && /^\d{1,10}$/.test(rawSeed) && Number(rawSeed) <= 0xffffffff;
  return {
    mode,
    stage: permittedStage,
    difficulty: params.get('difficulty') === 'expert' ? 'expert' : 'standard',
    seed:
      mode === 'campaign' || mode === 'practice'
        ? CAMPAIGNS[game][permittedStage - 1].seed
        : validSeed
          ? Number(rawSeed) >>> 0
          : fallbackSeed >>> 0,
  };
}

export interface RunResult {
  score: number;
  seconds: number;
  won: boolean;
  medals: [boolean, boolean, boolean];
  detail: string;
  /** A checkpoint clear unlocks a stage without adding ranked records or medals. */
  recordEligible?: boolean;
}
export interface RunRecord {
  score: number;
  seconds: number;
  medals: [boolean, boolean, boolean];
}
export interface ArcadeProgress {
  version: number;
  unlocked: number;
  cleared: number[];
  records: Record<string, RunRecord>;
}
export const emptyProgress = (version = 2): ArcadeProgress => ({
  version,
  unlocked: 1,
  cleared: [],
  records: {},
});
const finite = (v: unknown, max = 1e9): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;

export function decodeProgress(raw: string | null, version = 2): ArcadeProgress {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!value || value.version !== version) return emptyProgress(version);
    const cleared: number[] = Array.isArray(value.cleared)
      ? [
          ...new Set<number>(
            value.cleared.filter(
              (n: unknown) => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= 6
            )
          ),
        ].sort((a, b) => a - b)
      : [];
    const records: Record<string, RunRecord> = {};
    if (value.records && typeof value.records === 'object') {
      for (const [key, record] of Object.entries(value.records).slice(0, 80)) {
        // `motif` is only in Snake's old saves, which are still read for its earlier best.
        if (!/^(campaign|classic|motif):[1-6]:(standard|expert):(assisted|standard)$/.test(key))
          continue;
        const r = record as RunRecord;
        if (
          !r ||
          !finite(r.score) ||
          !finite(r.seconds, 86400) ||
          !Array.isArray(r.medals) ||
          r.medals.length !== 3 ||
          r.medals.some((v) => typeof v !== 'boolean')
        )
          continue;
        records[key] = { score: Math.floor(r.score), seconds: r.seconds, medals: [...r.medals] };
      }
    }
    let unlocked = 1;
    while (cleared.includes(unlocked) && unlocked < 6) unlocked++;
    return { version, unlocked, cleared, records };
  } catch {
    return emptyProgress(version);
  }
}

export function recordKey(options: RunOptions, assisted: boolean): string {
  return `${options.mode}:${options.mode === 'campaign' ? options.stage : 1}:${options.difficulty}:${assisted ? 'assisted' : 'standard'}`;
}

/** Return a new progress value. Practice never creates records or unlocks. */
export function recordResult(
  progress: ArcadeProgress,
  options: RunOptions,
  result: RunResult,
  assisted = false
): ArcadeProgress {
  if (options.mode === 'practice' || !finite(result.score) || !finite(result.seconds, 86400))
    return progress;
  const key = recordKey(options, assisted);
  const old = progress.records[key];
  const medals = result.medals.map((m, i) => Boolean(m || old?.medals[i])) as RunRecord['medals'];
  const record: RunRecord = {
    score: Math.max(old?.score ?? 0, Math.floor(result.score)),
    seconds: result.won ? Math.min(old?.seconds || Infinity, result.seconds) : (old?.seconds ?? 0),
    medals,
  };
  const cleared = [...progress.cleared];
  if (options.mode === 'campaign' && result.won && !cleared.includes(options.stage))
    cleared.push(options.stage);
  cleared.sort((a, b) => a - b);
  let unlocked = 1;
  while (cleared.includes(unlocked) && unlocked < 6) unlocked++;
  return {
    version: progress.version,
    cleared,
    unlocked,
    records:
      result.recordEligible === false
        ? { ...progress.records }
        : { ...progress.records, [key]: record },
  };
}

export function challengeUrl(path: string, options: RunOptions, version = RULES_VERSION): string {
  const params = new URLSearchParams({
    mode: options.mode,
    difficulty: options.difficulty,
    rules: String(version),
  });
  if (options.mode === 'campaign' || options.mode === 'practice')
    params.set('stage', String(options.stage));
  else params.set('seed', String(options.seed));
  return `${path}?${params}`;
}
