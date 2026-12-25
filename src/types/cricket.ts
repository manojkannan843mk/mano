export type MatchStatus = 'live' | 'upcoming' | 'completed';

export type BallEventType = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'wide' | 'noball';

export type CommentaryFilter = 'all' | 'boundaries' | 'wickets' | 'dots';

export type PredictionMarket = 'next_ball' | 'next_over';

export type PredictionStatus = 'pending' | 'won' | 'lost';

export type NavSection =
  | 'dashboard'
  | 'match'
  | 'predictions'
  | 'leaderboard'
  | 'ai'
  | 'admin'
  | 'auth';

export interface TeamInfo {
  code: string;
  name: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  captain: string;
}

export interface BattingEntry {
  id: string;
  name: string;
  role: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string;
  isOnStrike?: boolean;
  isNotOut: boolean;
}

export interface BowlingEntry {
  id: string;
  name: string;
  style: string;
  balls: number;
  maidens: number;
  runs: number;
  wickets: number;
  isCurrent?: boolean;
}

export interface FallOfWicket {
  wicket: number;
  score: number;
  overs: string;
  batter: string;
}

export interface OverSummary {
  overNumber: number;
  runs: number;
  wickets: number;
  bowler: string;
  outcomes: string[];
}

export interface Innings {
  teamCode: string;
  runs: number;
  wickets: number;
  balls: number;
  extras: {
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batting: BattingEntry[];
  bowling: BowlingEntry[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
}

export interface BallEvent {
  id: string;
  seq?: number;
  isLegal?: boolean;
  over: number;
  ballInOver: number;
  overLabel: string;
  batter: string;
  bowler: string;
  runsScored: number;
  eventType: BallEventType;
  badgeLabel: string;
  headline: string;
  description: string;
  timestamp: string;
  scoreAfter: string;
  oversAfter?: string;
  crrAfter?: number;
  rrrAfter?: number | null;
}

export interface SimulatorStatus {
  matchId: string;
  running: boolean;
  intervalMs: number;
  latestSeq: number;
  totalScriptedBalls: number;
  completed: boolean;
  lastBallAt: string | null;
  nextBallInMs: number | null;
  connectedClients: number;
}

export interface ReplayBallFrame extends BallEvent {
  seq: number;
  isLegal: boolean;
  runsAfter: number;
  wicketsAfter: number;
  ballsAfter: number;
  oversAfter: string;
  crrAfter: number;
  rrrAfter: number | null;
  statusNoteAfter: string;
  strikerAfter: string;
  nonStrikerAfter: string;
  bowlerFiguresAfter: string;
}

export interface Partnership {
  wicketLabel: string;
  batterA: string;
  batterARuns: number;
  batterABalls: number;
  batterB: string;
  batterBRuns: number;
  batterBBalls: number;
  totalRuns: number;
  totalBalls: number;
  isCurrent?: boolean;
}

export interface MatchVenueInfo {
  stadium: string;
  city: string;
  capacity: string;
  pitchReport: string;
  weather: string;
  toss: string;
  umpires: string;
  avgFirstInnings: number;
}

export interface CricketMatch {
  id: string;
  series: string;
  matchNumber: string;
  format: 'T20I' | 'T20' | 'ODI';
  status: MatchStatus;
  statusNote: string;
  startTime: string;
  totalOvers: number;
  target: number | null;
  bannerUrl: string;
  teamA: TeamInfo;
  teamB: TeamInfo;
  innings: Innings[];
  commentary: BallEvent[];
  partnerships: Partnership[];
  venue: MatchVenueInfo;
  playingXI: {
    teamA: string[];
    teamB: string[];
  };
  playerOfMatch?: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  avatarUrl?: string;
  teamSupport: string;
  text: string;
  timestamp: string;
  likes: number;
}

export interface PredictionOption {
  id: string;
  label: string;
  description: string;
  multiplier: number;
}

export interface PredictionRecord {
  id: string;
  userId: string;
  userName: string;
  matchId: string;
  matchLabel: string;
  market: PredictionMarket;
  pickId: string;
  pickLabel: string;
  stakePoints: number;
  multiplier: number;
  potentialPoints: number;
  awardedPoints: number;
  targetRef: string;
  status: PredictionStatus;
  createdAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  favoriteTeam: string;
  points: number;
  predictionsTotal: number;
  predictionsWon: number;
  accuracy: number;
  streak: number;
  avatarUrl?: string;
  rank?: number;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  favoriteTeam: string;
  role: 'fan' | 'admin';
  emailVerified?: boolean;
  points: number;
  predictionsTotal: number;
  predictionsWon: number;
  streak: number;
  avatarUrl?: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface AiBallCommentary {
  matchId: string;
  ballId: string;
  seq?: number;
  overLabel: string;
  headline: string;
  commentary: string;
  generatedAt: string;
  cached?: boolean;
}

export interface AiInningsSummary {
  headline: string;
  overview: string;
  highlights: string[];
  turningPoints: string[];
  keyPlayers: { name: string; team: string; impact: string }[];
  tacticalOutlook: string;
  phaseMomentum: { phase: string; leader: string; note: string }[];
  inningsLabel?: string;
  inningsIndex?: number;
  isInningsComplete?: boolean;
  generatedAt: string;
  cached?: boolean;
}
