import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
} from './cricket';
import type {
  BallEventType,
  CricketMatch,
  ReplayBallFrame,
} from '../types/cricket';

export interface ScriptedDelivery {
  eventType: BallEventType;
  /** Runs credited to the batter (0 for wides, dots, wickets; >= 0 on no-balls) */
  batterRuns: number;
  /** Extra penalty runs (1 for wide or no-ball, 0 otherwise) */
  extraRuns: number;
  /** Custom dismissal description when eventType === 'wicket' */
  dismissal?: string;
  badgeLabel: string;
  headline: string;
  description: string;
}

export interface MatchIntegrityReport {
  valid: boolean;
  errors: string[];
}

export interface ApplyDeliveryResult {
  match: CricketMatch;
  frame: ReplayBallFrame;
  overCompleted: boolean;
  inningsCompleted: boolean;
}

const DEMO_BATTING_ORDER: Array<{ id: string; name: string; role: string }> = [
  { id: 'ind_rohit', name: 'Rohit Sharma', role: 'Opener' },
  { id: 'ind_jaiswal', name: 'Yashasvi Jaiswal', role: 'Opener' },
  { id: 'ind_kohli', name: 'Virat Kohli', role: 'Top Order' },
  { id: 'ind_sky', name: 'Suryakumar Yadav (c)', role: 'Middle Order' },
  { id: 'ind_pandya', name: 'Hardik Pandya', role: 'All-Rounder' },
  { id: 'ind_rinku', name: 'Rinku Singh', role: 'Finisher' },
  { id: 'ind_jadeja', name: 'Ravindra Jadeja', role: 'All-Rounder' },
  { id: 'ind_axar', name: 'Axar Patel', role: 'All-Rounder' },
  { id: 'ind_bumrah', name: 'Jasprit Bumrah', role: 'Bowler' },
  { id: 'ind_arshdeep', name: 'Arshdeep Singh', role: 'Bowler' },
  { id: 'ind_kuldeep', name: 'Kuldeep Yadav', role: 'Bowler' },
];

const DEMO_BOWLING_UNIT: Array<{ id: string; name: string; style: string }> = [
  { id: 'aus_starc', name: 'Mitchell Starc', style: 'Left-arm fast' },
  { id: 'aus_hazlewood', name: 'Josh Hazlewood', style: 'Right-arm fast' },
  { id: 'aus_cummins', name: 'Pat Cummins (c)', style: 'Right-arm fast' },
  { id: 'aus_zampa', name: 'Adam Zampa', style: 'Leg-spin' },
  { id: 'aus_maxwell', name: 'Glenn Maxwell', style: 'Off-spin' },
];

// Deterministic, realistic 60+ ball chase sequence covering dots, singles, doubles, fours,
// sixes, wides, no-balls, maiden-worthy tight spells, wickets, strike rotation, and over changes.
export const DEMO_SCRIPTED_DELIVERIES: ScriptedDelivery[] = [
  // Over 1 — Mitchell Starc
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Sharp outswinger left alone', description: 'Starc hits a testing length outside off; leaves cleanly past the edge.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Crisp drive through extra cover', description: 'Overpitched delivery met with a high elbow and races to the rope.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Worked softly to mid-on', description: 'Rotates strike efficiently early in the powerplay.' },
  { eventType: 'wide', batterRuns: 0, extraRuns: 1, badgeLabel: 'Wd', headline: 'Wide down the leg side', description: 'Strays past the pads as the umpire stretches both arms wide. Free ball added.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Placed into deep square gap', description: 'Good hustling between the wickets brings back two.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Solid forward defense', description: 'Good length nipping back in, blocked cleanly back to the bowler.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Pull shot beats deep square', description: 'Short ball dispatched swiftly in front of square for a boundary.' },

  // Over 2 — Josh Hazlewood
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Tight line on fourth stump', description: 'Hazlewood hits his trademark hard length, defended back down the track.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Quick single past point', description: 'Opened the bat face late and slipped across to the other end.' },
  { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Picked up over fine leg', description: 'Effortless flick off the hip sails cleanly into the floodlit stands.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Beaten past the outside edge', description: 'Just a touch of seam movement off the pitch beats the drive.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Tucked cleanly to mid-wicket', description: 'Keeps the chase moving smoothly at the back end of over two.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Driven wide of deep cover', description: 'Athletic stop near the rope saves two runs.' },

  // Over 3 — Pat Cummins
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Pushed gently to mid-off', description: 'Sprints through for a sharp single as the fielder attacks.' },
  { eventType: 'wicket', batterRuns: 0, extraRuns: 0, badgeLabel: 'W', dismissal: 'c Inglis b Cummins', headline: 'WICKET! Edged behind to the keeper', description: 'Cummins pulls the length back slightly and draws a thick edge to Josh Inglis.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'New batter defends watchfully', description: 'Stays balanced behind the line to see off the hat-trick pressure ball.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Trademark cover drive', description: 'Gets off the mark in style with a glorious drive along the green turf.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Heavy length ball on off', description: 'Hits the splice slightly and drops dead at the crease.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Guided fine to third man', description: 'Smartly collects the single to keep strike rhythm steady.' },

  // Over 4 — Adam Zampa (spin introduced)
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Swept neatly to deep square', description: 'Reads the leg-break early and eases it into space.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Wrong-un grips and turns', description: 'Zampa gets sharp drift; defended carefully to short cover.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Inside-out over extra cover', description: 'Dances down the pitch and lofts cleanly over the inner ring.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Turned off the pads to long-on', description: 'Rotates strike comfortably against the spinner.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Cut hard behind square', description: 'Beats backward point for a well-run pair.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Tossed up, blocked calmly', description: 'Full on middle stump, respected straight back to Zampa.' },

  // Over 5 — Glenn Maxwell (tidy spell)
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Flat dart on off stump', description: 'Tight off-break keeps the batter pinned on the crease.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Cut straight to backward point', description: 'No gap there as the infield holds firm.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Skids onto the front pad', description: 'Stifled appeal for LBW, going slightly down leg.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Driven firmly back to Maxwell', description: 'Smart reflex stop prevents the single down the ground.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Swept right to short fine', description: 'Pressure building in a disciplined middle over.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'MAIDEN OVER! Six dots in a row', description: 'Clinical over from Maxwell slows the powerplay charge completely.' },

  // Over 6 — Mitchell Starc returns
  { eventType: 'noball', batterRuns: 4, extraRuns: 1, badgeLabel: 'Nb+4', headline: 'NO-BALL + FOUR! Slashed over slip', description: 'Oversteps the popping crease and concedes a free boundary plus extra run.' },
  { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Free hit launched downtown', description: 'Steps inside the line and smashes the free hit straight over the sightscreen.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Low full toss tapped to mid-on', description: 'Keeps the momentum buzzing after the big hits.' },
  { eventType: 'wicket', batterRuns: 0, extraRuns: 0, badgeLabel: 'W', dismissal: 'b Starc', headline: 'WICKET! Toe-crushing yorker strikes', description: 'Starc finds the base of leg stump with a thunderbolt at 146 km/h.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Driven fluently through mid-off', description: 'New batter opens up with crisp timing and runs two.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Short ball ducked safely', description: 'Good bounce from Starc closes out the eventful powerplay over.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Flicked off the toes', description: 'Beautiful wrist work threads mid-wicket and square leg.' },

  // Over 7 — Josh Hazlewood
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Steered cleanly to third man', description: 'Keeps scoreboard pressure firmly on the fielding side.' },
  { eventType: 'run', batterRuns: 3, extraRuns: 0, badgeLabel: '3', headline: 'Timed past cover, hard three', description: 'Brilliant placement forces a long chase to the boundary.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Backs away, jammed out', description: 'Hazlewood follows the batter smartly to deny room.' },
  { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Whipped effortlessly over deep square', description: 'Trademark wristy pickup sails high into the second tier.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Dropped into space at cover', description: 'Quick call earns an easy single.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Nudged to long-on', description: 'Solid 12-run over keeps India well ahead of par.' },

  // Over 8 — Pat Cummins
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Slower cutter grips into surface', description: 'Deceived on pace slightly and tapped straight back.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Late cut beats deep third', description: 'Uses the pace brilliantly to steer behind backward point.' },
  { eventType: 'wide', batterRuns: 0, extraRuns: 1, badgeLabel: 'Wd', headline: 'Wide outside off stump', description: 'Tried the wide yorker line and drifted just beyond the tramline.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Pulled calmly to deep mid-wicket', description: 'Smartly refuses the risky second run.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Lofted over mid-off ring', description: 'Just clears the leaping infielder for a brace.' },
  { eventType: 'wicket', batterRuns: 0, extraRuns: 0, badgeLabel: 'W', dismissal: 'c Maxwell b Cummins', headline: 'WICKET! Skies a pull shot', description: 'Slower bouncer forces a mistimed swing and Maxwell settles under it cleanly.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Punched to long-off for one', description: 'Hardik gets straight onto the board.' },

  // Over 9 — Adam Zampa
  { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Downtown straight over Zampa', description: 'Clean vertical bat swing sends the ball soaring 88 metres.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Worked across to long-on', description: 'Smart follow-up single keeps the bowler guessing.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Swept crisply behind square', description: 'Finds the exact gap between two boundary riders.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Tucked quietly to square leg', description: 'Keeps the required rate comfortably below six.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Beats the sweep attempt', description: 'Zampa fires it flatter outside off and avoids damage.' },
  { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Placed wide of deep mid-wicket', description: 'Strong sprinting closes a commanding over for India.' },

  // Over 10 — Glenn Maxwell
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Eased down the ground', description: 'Minimal risk with wickets in hand and control intact.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Cut firmly past point', description: 'Short and wide punished fiercely to the fence.' },
  { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Slog-swept deep into the crowd', description: 'Massive strike lifts the stadium roar under the lights.' },
  { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Chipped gently into deep cover', description: 'Rotates strike smoothly as target draws near.' },
  { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Quick dart pushed to mid-wicket', description: 'No run available on the tidy defensive prod.' },
  { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Cracked past extra cover', description: 'Finishing flourish marches India closer to victory.' },
];

export function formatIstClock(date: Date = new Date()): string {
  return (
    date.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

/**
 * Returns the deterministic scripted delivery for any 1-based sequence index.
 * Loops cleanly using cricket-safe templates after the scripted block if a match goes deeper.
 */
export function getScriptedDelivery(seq: number): ScriptedDelivery {
  const index = Math.max(0, seq - 1);
  if (index < DEMO_SCRIPTED_DELIVERIES.length) {
    return DEMO_SCRIPTED_DELIVERIES[index];
  }
  const fallbackCycle: ScriptedDelivery[] = [
    { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Driven into the gap for one', description: 'Disciplined strike rotation keeps the innings flowing steadily.' },
    { eventType: 'dot', batterRuns: 0, extraRuns: 0, badgeLabel: '0', headline: 'Good length defended cleanly', description: 'Bowler hits a tight channel outside off stump.' },
    { eventType: 'four', batterRuns: 4, extraRuns: 0, badgeLabel: '4', headline: 'FOUR! Pierces the cover ring', description: 'Crisp timing finds the lightning-fast outfield.' },
    { eventType: 'run', batterRuns: 2, extraRuns: 0, badgeLabel: '2', headline: 'Hustled hard for two runs', description: 'Clever placement beats the sweeping fielder.' },
    { eventType: 'six', batterRuns: 6, extraRuns: 0, badgeLabel: '6', headline: 'SIX! Launched over long-on', description: 'High arc carries comfortably over the boundary cushions.' },
    { eventType: 'run', batterRuns: 1, extraRuns: 0, badgeLabel: '1', headline: 'Turned off the hip for a single', description: 'Easy rotation keeps pressure on the fielding unit.' },
  ];
  return fallbackCycle[index % fallbackCycle.length];
}

export function createInitialDemoMatch(): CricketMatch {
  const totalOvers = 20;
  const target = 168;
  return {
    id: 'demo',
    series: 'Krikbuzz Live Demo Engine',
    matchNumber: 'Live Demo T20',
    format: 'T20',
    status: 'live',
    statusNote: `India need ${target} runs in ${totalOvers * 6} balls (RRR ${calculateRequiredRunRate(target, 0, totalOvers * 6).toFixed(2)})`,
    startTime: 'Live Now · Auto-ball every 3s',
    totalOvers,
    target,
    bannerUrl: '/src/assets/images/match_banner_wankhede_1798126658550.jpg',
    teamA: {
      code: 'AUS',
      name: 'Australia',
      shortName: 'AUS',
      primaryColor: '#EAB308',
      accentColor: '#FDE047',
      captain: 'Pat Cummins',
    },
    teamB: {
      code: 'IND',
      name: 'India',
      shortName: 'IND',
      primaryColor: '#2563EB',
      accentColor: '#38BDF8',
      captain: 'Suryakumar Yadav',
    },
    innings: [
      {
        teamCode: 'AUS',
        runs: 167,
        wickets: 7,
        balls: 120,
        extras: { wides: 6, noBalls: 1, byes: 1, legByes: 3 },
        batting: [
          { id: 'aus_head', name: 'Travis Head', role: 'Opener', runs: 48, balls: 27, fours: 6, sixes: 2, dismissal: 'c Kohli b Bumrah', isNotOut: false },
          { id: 'aus_marsh', name: 'Mitchell Marsh', role: 'Opener', runs: 22, balls: 18, fours: 2, sixes: 1, dismissal: 'lbw b Arshdeep', isNotOut: false },
          { id: 'aus_smith', name: 'Steve Smith', role: 'Top Order', runs: 31, balls: 26, fours: 3, sixes: 0, dismissal: 'b Kuldeep', isNotOut: false },
          { id: 'aus_maxwell', name: 'Glenn Maxwell', role: 'All-Rounder', runs: 29, balls: 19, fours: 2, sixes: 2, dismissal: 'c Pandya b Bumrah', isNotOut: false },
          { id: 'aus_inglis', name: 'Josh Inglis', role: 'WK-Batter', runs: 14, balls: 13, fours: 1, sixes: 0, dismissal: 'c Jaiswal b Jadeja', isNotOut: false },
          { id: 'aus_stoinis', name: 'Marcus Stoinis', role: 'All-Rounder', runs: 8, balls: 9, fours: 1, sixes: 0, dismissal: 'b Arshdeep', isNotOut: false },
          { id: 'aus_cummins', name: 'Pat Cummins (c)', role: 'Bowler', runs: 3, balls: 5, fours: 0, sixes: 0, dismissal: 'c Rinku b Bumrah', isNotOut: false },
          { id: 'aus_starc', name: 'Mitchell Starc', role: 'Bowler', runs: 1, balls: 3, fours: 0, sixes: 0, dismissal: 'not out', isNotOut: true },
        ],
        bowling: [
          { id: 'ind_bowl_bumrah', name: 'Jasprit Bumrah', style: 'Right-arm fast', balls: 24, maidens: 0, runs: 26, wickets: 3 },
          { id: 'ind_bowl_arshdeep', name: 'Arshdeep Singh', style: 'Left-arm fast', balls: 24, maidens: 0, runs: 35, wickets: 2 },
          { id: 'ind_bowl_kuldeep', name: 'Kuldeep Yadav', style: 'Wrist-spin', balls: 24, maidens: 0, runs: 31, wickets: 1 },
          { id: 'ind_bowl_jadeja', name: 'Ravindra Jadeja', style: 'Left-arm spin', balls: 24, maidens: 0, runs: 33, wickets: 1 },
          { id: 'ind_bowl_pandya', name: 'Hardik Pandya', style: 'Right-arm medium', balls: 24, maidens: 0, runs: 38, wickets: 0 },
        ],
        fallOfWickets: [
          { wicket: 1, score: 52, overs: '5.3', batter: 'Mitchell Marsh' },
          { wicket: 2, score: 78, overs: '8.1', batter: 'Travis Head' },
          { wicket: 3, score: 112, overs: '12.4', batter: 'Steve Smith' },
          { wicket: 4, score: 138, overs: '15.2', batter: 'Glenn Maxwell' },
          { wicket: 5, score: 149, overs: '17.0', batter: 'Josh Inglis' },
          { wicket: 6, score: 161, overs: '18.5', batter: 'Marcus Stoinis' },
          { wicket: 7, score: 166, overs: '19.4', batter: 'Pat Cummins (c)' },
        ],
        overSummaries: [
          { overNumber: 1, runs: 9, wickets: 0, bowler: 'Arshdeep', outcomes: ['1', '4', '0', '2', '1', '1'] },
          { overNumber: 2, runs: 7, wickets: 0, bowler: 'Bumrah', outcomes: ['0', '1', '4', '0', '1', '1'] },
          { overNumber: 3, runs: 11, wickets: 0, bowler: 'Arshdeep', outcomes: ['4', '1', '2', '0', '4', '0'] },
          { overNumber: 4, runs: 8, wickets: 0, bowler: 'Pandya', outcomes: ['1', '1', '4', '1', '1', '0'] },
          { overNumber: 5, runs: 10, wickets: 0, bowler: 'Bumrah', outcomes: ['6', '1', '1', '0', '1', '1'] },
          { overNumber: 6, runs: 8, wickets: 1, bowler: 'Arshdeep', outcomes: ['4', '1', 'W', '0', '2', '1'] },
        ],
      },
      {
        teamCode: 'IND',
        runs: 0,
        wickets: 0,
        balls: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
        batting: [
          { ...DEMO_BATTING_ORDER[0], runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: 'batting', isNotOut: true, isOnStrike: true },
          { ...DEMO_BATTING_ORDER[1], runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: 'batting', isNotOut: true, isOnStrike: false },
        ],
        bowling: DEMO_BOWLING_UNIT.map((bw, idx) => ({
          ...bw,
          balls: 0,
          maidens: 0,
          runs: 0,
          wickets: 0,
          isCurrent: idx === 0,
        })),
        fallOfWickets: [],
        overSummaries: [],
      },
    ],
    commentary: [],
    partnerships: [
      {
        wicketLabel: '1st Wkt (Current)',
        batterA: DEMO_BATTING_ORDER[0].name,
        batterARuns: 0,
        batterABalls: 0,
        batterB: DEMO_BATTING_ORDER[1].name,
        batterBBalls: 0,
        batterBRuns: 0,
        totalRuns: 0,
        totalBalls: 0,
        isCurrent: true,
      },
    ],
    venue: {
      stadium: 'Wankhede Stadium',
      city: 'Mumbai, India',
      capacity: '33,108',
      pitchReport: 'True batting track with carry for new-ball quicks and crisp outfield value.',
      weather: '26°C · Clear coastal evening',
      toss: 'India won the toss and elected to bowl first',
      umpires: 'Nitin Menon, Richard Kettleborough',
      avgFirstInnings: 171,
    },
    playingXI: {
      teamA: ['Travis Head', 'Mitchell Marsh', 'Steve Smith', 'Glenn Maxwell', 'Josh Inglis', 'Marcus Stoinis', 'Tim David', 'Pat Cummins (c)', 'Mitchell Starc', 'Adam Zampa', 'Josh Hazlewood'],
      teamB: DEMO_BATTING_ORDER.map((b) => b.name),
    },
  };
}

/**
 * Applies a single delivery to the active chasing/current innings with strictly consistent cricket math.
 * Mutates nothing in place — returns a fresh deep-cloned match state and a replay frame snapshot.
 */
export function applyDeliveryToMatch(
  sourceMatch: CricketMatch,
  delivery: ScriptedDelivery,
  seq: number,
  timestampLabel: string = formatIstClock(),
): ApplyDeliveryResult {
  const match = structuredClone(sourceMatch);
  const inn = match.innings[match.innings.length - 1];
  if (!inn || match.status !== 'live') {
    throw new Error('Cannot apply delivery to a non-live match.');
  }

  const isLegal = delivery.eventType !== 'wide' && delivery.eventType !== 'noball';
  const totalRunsOnBall = delivery.batterRuns + delivery.extraRuns;

  const completedOversBefore = Math.floor(inn.balls / 6);
  const ballInOverDisplay = (inn.balls % 6) + 1;
  const overLabel = `${completedOversBefore}.${ballInOverDisplay}`;
  const currentOverNumber = completedOversBefore + 1;

  const striker =
    inn.batting.find((b) => b.isNotOut && b.isOnStrike) ??
    inn.batting.find((b) => b.isNotOut);
  const nonStriker = inn.batting.find((b) => b.isNotOut && b !== striker);
  const currentBowler =
    inn.bowling.find((bw) => bw.isCurrent) ?? inn.bowling[0];

  const strikerName = striker?.name ?? 'Batter';
  const nonStrikerName = nonStriker?.name ?? 'Non-Striker';
  const bowlerName = currentBowler?.name ?? 'Bowler';

  // Team totals
  inn.runs += totalRunsOnBall;
  if (isLegal) {
    inn.balls += 1;
  }
  if (delivery.eventType === 'wide') inn.extras.wides += delivery.extraRuns;
  if (delivery.eventType === 'noball') inn.extras.noBalls += delivery.extraRuns;

  // Bowler accounting (runs charged include wides & no-balls)
  if (currentBowler) {
    if (isLegal) currentBowler.balls += 1;
    currentBowler.runs += totalRunsOnBall;
    if (delivery.eventType === 'wicket') currentBowler.wickets += 1;
  }

  // Over summary accounting
  let overObj = inn.overSummaries.find((o) => o.overNumber === currentOverNumber);
  if (!overObj) {
    const cleanParts = bowlerName.replace(/\(c\)/gi, '').trim().split(/\s+/);
    const bowlerSurname = cleanParts[cleanParts.length - 1] ?? bowlerName;
    overObj = {
      overNumber: currentOverNumber,
      runs: 0,
      wickets: 0,
      bowler: bowlerSurname,
      outcomes: [],
    };
    inn.overSummaries.push(overObj);
  }
  overObj.runs += totalRunsOnBall;
  if (delivery.eventType === 'wicket') overObj.wickets += 1;
  overObj.outcomes.push(delivery.badgeLabel);

  // Batter & partnership accounting
  const curPs = match.partnerships.find((p) => p.isCurrent);
  let nextBatterName: string | null = null;

  if (striker) {
    // Wides do NOT count as a ball faced by the batter; legal balls & no-balls DO
    if (delivery.eventType !== 'wide') {
      striker.balls += 1;
    }
    striker.runs += delivery.batterRuns;
    if (delivery.eventType === 'four' || (delivery.eventType === 'noball' && delivery.batterRuns === 4)) {
      striker.fours += 1;
    }
    if (delivery.eventType === 'six' || (delivery.eventType === 'noball' && delivery.batterRuns === 6)) {
      striker.sixes += 1;
    }

    if (curPs) {
      curPs.totalRuns += totalRunsOnBall;
      if (isLegal) curPs.totalBalls += 1;
      if (curPs.batterA === striker.name) {
        curPs.batterARuns += delivery.batterRuns;
        if (delivery.eventType !== 'wide') curPs.batterABalls += 1;
      } else if (curPs.batterB === striker.name) {
        curPs.batterBRuns += delivery.batterRuns;
        if (delivery.eventType !== 'wide') curPs.batterBBalls += 1;
      }
    }

    if (delivery.eventType === 'wicket') {
      inn.wickets += 1;
      striker.isNotOut = false;
      striker.isOnStrike = false;
      striker.dismissal =
        delivery.dismissal ?? `c deep b ${bowlerName.split(' ')[0] ?? 'bowler'}`;
      inn.fallOfWickets.push({
        wicket: inn.wickets,
        score: inn.runs,
        overs: formatOvers(inn.balls),
        batter: striker.name,
      });

      if (curPs) {
        curPs.isCurrent = false;
      }

      if (inn.wickets < 10) {
        const nextIdx = inn.batting.length;
        const nextTemplate =
          DEMO_BATTING_ORDER[nextIdx] ?? {
            id: `batter_${nextIdx + 1}`,
            name: `Batter ${nextIdx + 1}`,
            role: 'Batter',
          };
        nextBatterName = nextTemplate.name;
        inn.batting.push({
          ...nextTemplate,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          dismissal: 'batting',
          isNotOut: true,
          isOnStrike: true,
        });
        match.partnerships.push({
          wicketLabel: `${inn.wickets + 1}${inn.wickets + 1 === 2 ? 'nd' : inn.wickets + 1 === 3 ? 'rd' : 'th'} Wkt (Current)`,
          batterA: nextTemplate.name,
          batterARuns: 0,
          batterABalls: 0,
          batterB: nonStriker?.name ?? 'Partner',
          batterBRuns: 0,
          batterBBalls: 0,
          totalRuns: 0,
          totalBalls: 0,
          isCurrent: true,
        });
      }
    } else if (delivery.batterRuns % 2 === 1 && nonStriker) {
      striker.isOnStrike = false;
      nonStriker.isOnStrike = true;
    }
  }

  // Legal over completion: maidens, strike swap, next bowler rotation
  const overCompleted = isLegal && inn.balls > 0 && inn.balls % 6 === 0;
  if (overCompleted) {
    if (currentBowler && overObj.runs === 0) {
      currentBowler.maidens += 1;
    }

    const activeBatters = inn.batting.filter((b) => b.isNotOut);
    if (activeBatters.length === 2) {
      const a = activeBatters[0];
      const b = activeBatters[1];
      const prevA = Boolean(a.isOnStrike);
      a.isOnStrike = !prevA;
      b.isOnStrike = prevA;
    }

    if (inn.bowling.length > 1) {
      const curIdx = inn.bowling.findIndex((bw) => bw.isCurrent);
      inn.bowling.forEach((bw) => {
        bw.isCurrent = false;
      });
      const nextBowlerIdx = (Math.max(0, curIdx) + 1) % inn.bowling.length;
      inn.bowling[nextBowlerIdx].isCurrent = true;
    }
  }

  // Compute match rates & completion status
  const totalBallsLimit = match.totalOvers * 6;
  const ballsRemaining = Math.max(0, totalBallsLimit - inn.balls);
  const crrAfter = calculateRunRate(inn.runs, inn.balls);
  const rrrAfter =
    match.target !== null
      ? calculateRequiredRunRate(match.target, inn.runs, ballsRemaining)
      : null;

  let inningsCompleted = false;
  if (match.target !== null) {
    const needed = match.target - inn.runs;
    if (needed <= 0) {
      match.status = 'completed';
      inningsCompleted = true;
      match.statusNote = `${match.teamB.name} won by ${10 - inn.wickets} wickets`;
    } else if (ballsRemaining <= 0 || inn.wickets >= 10) {
      match.status = 'completed';
      inningsCompleted = true;
      match.statusNote = `${match.teamA.name} won by ${needed - 1} runs`;
    } else {
      match.statusNote = `${match.teamB.name} need ${needed} runs in ${ballsRemaining} balls (RRR ${rrrAfter?.toFixed(2)})`;
    }
  } else if (ballsRemaining <= 0 || inn.wickets >= 10) {
    match.status = 'completed';
    inningsCompleted = true;
    match.statusNote = `${inn.teamCode} finished on ${inn.runs}/${inn.wickets} (${formatOvers(inn.balls)} ov)`;
  } else {
    match.statusNote = `${inn.teamCode} batting · CRR ${crrAfter.toFixed(2)}`;
  }

  const oversAfter = formatOvers(inn.balls);
  const bowlerFiguresAfter = currentBowler
    ? `${currentBowler.wickets}/${currentBowler.runs} (${formatOvers(currentBowler.balls)})`
    : '0/0 (0.0)';

  const frame: ReplayBallFrame = {
    id: `${match.id}_seq_${seq}`,
    seq,
    isLegal,
    over: completedOversBefore,
    ballInOver: ballInOverDisplay,
    overLabel,
    batter: strikerName,
    bowler: bowlerName,
    runsScored: totalRunsOnBall,
    eventType: delivery.eventType,
    badgeLabel: delivery.badgeLabel,
    headline: delivery.headline,
    description: delivery.description,
    timestamp: timestampLabel,
    scoreAfter: `${inn.runs}/${inn.wickets}`,
    runsAfter: inn.runs,
    wicketsAfter: inn.wickets,
    ballsAfter: inn.balls,
    oversAfter,
    crrAfter,
    rrrAfter,
    statusNoteAfter: match.statusNote,
    strikerAfter: nextBatterName ?? (striker?.isOnStrike ? strikerName : nonStrikerName),
    nonStrikerAfter:
      nextBatterName !== null
        ? nonStrikerName
        : striker?.isOnStrike
          ? nonStrikerName
          : strikerName,
    bowlerFiguresAfter,
  };

  match.commentary.unshift(frame);

  return {
    match,
    frame,
    overCompleted,
    inningsCompleted,
  };
}

/**
 * Verifies core mathematical invariants across the active innings scorecard.
 */
export function verifyInningsIntegrity(match: CricketMatch): MatchIntegrityReport {
  const errors: string[] = [];
  const inn = match.innings[match.innings.length - 1];
  if (!inn) {
    return { valid: true, errors };
  }

  const batterRuns = inn.batting.reduce((sum, b) => sum + b.runs, 0);
  const extrasTotal =
    inn.extras.wides + inn.extras.noBalls + inn.extras.byes + inn.extras.legByes;
  if (batterRuns + extrasTotal !== inn.runs) {
    errors.push(`Team runs (${inn.runs}) != batter runs (${batterRuns}) + extras (${extrasTotal})`);
  }

  const bowlerRuns = inn.bowling.reduce((sum, bw) => sum + bw.runs, 0);
  const byeExtras = inn.extras.byes + inn.extras.legByes;
  if (bowlerRuns + byeExtras !== inn.runs) {
    errors.push(`Team runs (${inn.runs}) != bowler runs (${bowlerRuns}) + byes/legByes (${byeExtras})`);
  }

  const bowlerBalls = inn.bowling.reduce((sum, bw) => sum + bw.balls, 0);
  if (bowlerBalls !== inn.balls) {
    errors.push(`Team legal balls (${inn.balls}) != sum of bowler balls (${bowlerBalls})`);
  }

  if (inn.fallOfWickets.length !== inn.wickets) {
    errors.push(`Team wickets (${inn.wickets}) != fallOfWickets length (${inn.fallOfWickets.length})`);
  }

  const bowlerWickets = inn.bowling.reduce((sum, bw) => sum + bw.wickets, 0);
  if (bowlerWickets !== inn.wickets) {
    errors.push(`Team wickets (${inn.wickets}) != sum of bowler wickets (${bowlerWickets})`);
  }

  const overRuns = inn.overSummaries.reduce((sum, o) => sum + o.runs, 0);
  if (overRuns !== inn.runs) {
    errors.push(`Team runs (${inn.runs}) != sum of overSummaries runs (${overRuns})`);
  }

  const overWickets = inn.overSummaries.reduce((sum, o) => sum + o.wickets, 0);
  if (overWickets !== inn.wickets) {
    errors.push(`Team wickets (${inn.wickets}) != sum of overSummaries wickets (${overWickets})`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
