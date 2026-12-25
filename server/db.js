import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { hashPassword } from './auth.js';

export function createDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      short_title TEXT NOT NULL,
      team_a_json TEXT NOT NULL,
      team_b_json TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL,
      max_overs INTEGER NOT NULL DEFAULT 5,
      max_wickets INTEGER NOT NULL DEFAULT 10,
      cycle INTEGER NOT NULL DEFAULT 1,
      last_seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      over_display TEXT NOT NULL,
      legal INTEGER NOT NULL CHECK (legal IN (0, 1)),
      runs_off_bat INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      total_runs INTEGER NOT NULL DEFAULT 0,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_player TEXT,
      batter TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      next_striker TEXT NOT NULL,
      next_non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      label TEXT NOT NULL,
      commentary TEXT,
      shot_meta_json TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      status TEXT NOT NULL CHECK (status IN ('pending', 'scored')) DEFAULT 'pending',
      points INTEGER NOT NULL DEFAULT 0,
      outcome TEXT,
      actual_runs INTEGER,
      actual_bucket TEXT,
      created_at TEXT NOT NULL,
      scored_at TEXT,
      UNIQUE(match_id, cycle, user_id, innings, over)
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup
      ON predictions(match_id, cycle, innings, over, status);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
      summary_text TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings)
    );
  `);

  const now = new Date().toISOString();

  // Safe migration if upgrading an existing local SQLite file
  const ballCols = db.prepare('PRAGMA table_info(balls)').all().map((c) => c.name);
  if (!ballCols.includes('shot_meta_json')) {
    db.exec('ALTER TABLE balls ADD COLUMN shot_meta_json TEXT');
  }

  // Seed default admin if not present
  const existingAdmin = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(config.adminEmail);
  if (!existingAdmin) {
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      config.adminEmail,
      config.adminName,
      hashPassword(config.adminPassword),
      'admin',
      now
    );
  }

  // Seed always-live demo match with id "demo"
  const existingDemo = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (!existingDemo) {
    const teamA = {
      name: 'India',
      shortName: 'IND',
      color: '#1d4ed8',
    };
    const teamB = {
      name: 'Australia',
      shortName: 'AUS',
      color: '#eab308',
    };
    db.prepare(
      `INSERT INTO matches (
        id, title, short_title, team_a_json, team_b_json, venue, format,
        max_overs, max_wickets, cycle, last_seq, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'demo',
      'India vs Australia — Live T20 Clash',
      'IND vs AUS',
      JSON.stringify(teamA),
      JSON.stringify(teamB),
      'Wankhede Stadium, Mumbai',
      `T${config.demoOversPerInnings} Live`,
      config.demoOversPerInnings,
      10,
      1,
      0,
      now,
      now
    );
  }

  return db;
}

export function mapMatchRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    shortTitle: row.short_title,
    teamA: JSON.parse(row.team_a_json),
    teamB: JSON.parse(row.team_b_json),
    venue: row.venue,
    format: row.format,
    maxOvers: row.max_overs,
    maxWickets: row.max_wickets,
    cycle: row.cycle,
    lastSeq: row.last_seq,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapBallRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    matchId: row.match_id,
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    overDisplay: row.over_display,
    legal: Boolean(row.legal),
    runsOffBat: row.runs_off_bat,
    extras: row.extras,
    extraType: row.extra_type || null,
    totalRuns: row.total_runs,
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    dismissedPlayer: row.dismissed_player || null,
    batter: row.batter,
    nonStriker: row.non_striker,
    nextStriker: row.next_striker,
    nextNonStriker: row.next_non_striker,
    bowler: row.bowler,
    label: row.label,
    commentary: row.commentary || null,
    shotMeta: row.shot_meta_json ? JSON.parse(row.shot_meta_json) : null,
    timestamp: row.created_at,
  };
}

export function createStore(db) {
  const stmts = {
    getUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
    getUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    insertUser: db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ),

    listMatches: db.prepare('SELECT * FROM matches ORDER BY id = ? DESC, created_at ASC'),
    getMatch: db.prepare('SELECT * FROM matches WHERE id = ?'),
    updateMatchCycle: db.prepare(
      'UPDATE matches SET cycle = ?, updated_at = ? WHERE id = ?'
    ),

    getCycleBalls: db.prepare(
      'SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC'
    ),
    getBallsSince: db.prepare(
      'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC'
    ),
    getBallBySeq: db.prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?'),
    insertBall: db.prepare(`
      INSERT INTO balls (
        id, match_id, seq, cycle, innings, over, ball_in_over, over_display,
        legal, runs_off_bat, extras, extra_type, total_runs,
        is_wicket, wicket_type, dismissed_player,
        batter, non_striker, next_striker, next_non_striker, bowler,
        label, commentary, shot_meta_json, created_at
      ) VALUES (
        @id, @match_id, @seq, @cycle, @innings, @over, @ball_in_over, @over_display,
        @legal, @runs_off_bat, @extras, @extra_type, @total_runs,
        @is_wicket, @wicket_type, @dismissed_player,
        @batter, @non_striker, @next_striker, @next_non_striker, @bowler,
        @label, @commentary, @shot_meta_json, @created_at
      )
    `),
    updateBallCommentary: db.prepare(
      'UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?'
    ),
    incrementMatchSeq: db.prepare(
      'UPDATE matches SET last_seq = ?, updated_at = ? WHERE id = ?'
    ),

    insertPrediction: db.prepare(`
      INSERT INTO predictions (
        id, match_id, cycle, user_id, innings, over, bucket, status, points, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)
    `),
    getUserPrediction: db.prepare(
      'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? AND innings = ? AND over = ?'
    ),
    getUserPredictionsForCycle: db.prepare(
      'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? ORDER BY innings ASC, over ASC'
    ),
    getPendingOverPredictions: db.prepare(
      "SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ? AND status = 'pending'"
    ),
    scorePredictionRow: db.prepare(
      "UPDATE predictions SET status = 'scored', points = ?, outcome = ?, actual_runs = ?, actual_bucket = ?, scored_at = ? WHERE id = ?"
    ),
    getLeaderboard: db.prepare(`
      SELECT
        u.id AS userId,
        u.name AS name,
        COALESCE(SUM(p.points), 0) AS points,
        COUNT(p.id) AS totalPredictions,
        SUM(CASE WHEN p.outcome = 'exact' THEN 1 ELSE 0 END) AS exactHits,
        SUM(CASE WHEN p.outcome = 'adjacent' THEN 1 ELSE 0 END) AS adjacentHits,
        SUM(CASE WHEN p.status = 'scored' THEN 1 ELSE 0 END) AS scoredCount
      FROM predictions p
      JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ?
      GROUP BY u.id, u.name
      ORDER BY points DESC, exactHits DESC, totalPredictions ASC, u.name ASC
      LIMIT 50
    `),

    insertChat: db.prepare(
      'INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ),
    getRecentChat: db.prepare(
      'SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?'
    ),

    getInningsSummary: db.prepare(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? AND innings = ?'
    ),
    getCycleSummaries: db.prepare(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC'
    ),
    insertInningsSummary: db.prepare(`
      INSERT OR IGNORE INTO innings_summaries (
        id, match_id, cycle, innings, summary_text, highlights_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
  };

  const appendBallTx = db.transaction((matchId, ballInput) => {
    const matchRow = stmts.getMatch.get(matchId);
    if (!matchRow) throw new Error(`Match ${matchId} not found`);
    const nextSeq = matchRow.last_seq + 1;
    const now = ballInput.timestamp || new Date().toISOString();

    const row = {
      id: crypto.randomUUID(),
      match_id: matchId,
      seq: nextSeq,
      cycle: ballInput.cycle ?? matchRow.cycle,
      innings: ballInput.innings,
      over: ballInput.over,
      ball_in_over: ballInput.ballInOver,
      over_display: ballInput.overDisplay,
      legal: ballInput.legal ? 1 : 0,
      runs_off_bat: ballInput.runsOffBat ?? 0,
      extras: ballInput.extras ?? 0,
      extra_type: ballInput.extraType || null,
      total_runs: ballInput.totalRuns ?? 0,
      is_wicket: ballInput.isWicket ? 1 : 0,
      wicket_type: ballInput.wicketType || null,
      dismissed_player: ballInput.dismissedPlayer || null,
      batter: ballInput.batter,
      non_striker: ballInput.nonStriker,
      next_striker: ballInput.nextStriker || ballInput.batter,
      next_non_striker: ballInput.nextNonStriker || ballInput.nonStriker,
      bowler: ballInput.bowler,
      label: ballInput.label,
      commentary: ballInput.commentary || null,
      shot_meta_json: ballInput.shotMeta ? JSON.stringify(ballInput.shotMeta) : null,
      created_at: now,
    };

    stmts.insertBall.run(row);
    stmts.incrementMatchSeq.run(nextSeq, now, matchId);

    return mapBallRow(row);
  });

  return {
    db,
    getUserById(id) {
      return stmts.getUserById.get(id);
    },
    getUserByEmail(email) {
      return stmts.getUserByEmail.get(String(email).toLowerCase());
    },
    createUser({ email, name, passwordHash, role = 'fan' }) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

  // Safe migration if upgrading an existing local SQLite file
  const ballCols = db.prepare('PRAGMA table_info(balls)').all().map((c) => c.name);
  if (!ballCols.includes('shot_meta_json')) {
    db.exec('ALTER TABLE balls ADD COLUMN shot_meta_json TEXT');
  }
      stmts.insertUser.run(id, email.toLowerCase(), name, passwordHash, role, now);
      return stmts.getUserById.get(id);
    },

    listMatches() {
      return stmts.listMatches.all('demo').map(mapMatchRow);
    },
    getMatch(id) {
      return mapMatchRow(stmts.getMatch.get(id));
    },
    advanceMatchCycle(matchId) {
      const match = stmts.getMatch.get(matchId);
      if (!match) return null;
      const nextCycle = match.cycle + 1;
      stmts.updateMatchCycle.run(nextCycle, new Date().toISOString(), matchId);
      return mapMatchRow(stmts.getMatch.get(matchId));
    },

    getCycleBalls(matchId, cycle) {
      return stmts.getCycleBalls.all(matchId, cycle).map(mapBallRow);
    },
    getBallsSince(matchId, sinceSeq = 0) {
      return stmts.getBallsSince.all(matchId, Number(sinceSeq) || 0).map(mapBallRow);
    },
    getBallBySeq(matchId, seq) {
      return mapBallRow(stmts.getBallBySeq.get(matchId, seq));
    },
    appendBall(matchId, ballInput) {
      return appendBallTx(matchId, ballInput);
    },
    setBallCommentary(matchId, seq, commentary) {
      stmts.updateBallCommentary.run(commentary, matchId, seq);
    },

    createPrediction({ matchId, cycle, userId, innings, over, bucket }) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

  // Safe migration if upgrading an existing local SQLite file
  const ballCols = db.prepare('PRAGMA table_info(balls)').all().map((c) => c.name);
  if (!ballCols.includes('shot_meta_json')) {
    db.exec('ALTER TABLE balls ADD COLUMN shot_meta_json TEXT');
  }
      stmts.insertPrediction.run(id, matchId, cycle, userId, innings, over, bucket, now);
      return {
        id,
        matchId,
        cycle,
        userId,
        innings,
        over,
        bucket,
        status: 'pending',
        points: 0,
        createdAt: now,
      };
    },
    getUserPrediction(matchId, cycle, userId, innings, over) {
      return stmts.getUserPrediction.get(matchId, cycle, userId, innings, over);
    },
    getUserPredictionsForCycle(matchId, cycle, userId) {
      return stmts.getUserPredictionsForCycle.all(matchId, cycle, userId);
    },
    getPendingOverPredictions(matchId, cycle, innings, over) {
      return stmts.getPendingOverPredictions.all(matchId, cycle, innings, over);
    },
    scorePredictionRow(id, { points, outcome, actualRuns, actualBucket }) {
      stmts.scorePredictionRow.run(
        points,
        outcome,
        actualRuns,
        actualBucket,
        new Date().toISOString(),
        id
      );
    },
    getLeaderboard(matchId) {
      const rows = stmts.getLeaderboard.all(matchId);
      return rows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.userId,
        name: row.name,
        points: row.points,
        totalPredictions: row.totalPredictions,
        exactHits: row.exactHits,
        adjacentHits: row.adjacentHits,
        scoredCount: row.scoredCount,
      }));
    },

    addChatMessage({ matchId, userId, userName, userRole, text }) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

  // Safe migration if upgrading an existing local SQLite file
  const ballCols = db.prepare('PRAGMA table_info(balls)').all().map((c) => c.name);
  if (!ballCols.includes('shot_meta_json')) {
    db.exec('ALTER TABLE balls ADD COLUMN shot_meta_json TEXT');
  }
      stmts.insertChat.run(id, matchId, userId, userName, userRole, text, now);
      return {
        id,
        matchId,
        userId,
        userName,
        userRole,
        text,
        createdAt: now,
      };
    },
    getRecentChat(matchId, limit = 50) {
      return stmts.getRecentChat
        .all(matchId, limit)
        .reverse()
        .map((r) => ({
          id: r.id,
          matchId: r.match_id,
          userId: r.user_id,
          userName: r.user_name,
          userRole: r.user_role,
          text: r.text,
          createdAt: r.created_at,
        }));
    },

    getInningsSummary(matchId, cycle, innings) {
      const row = stmts.getInningsSummary.get(matchId, cycle, innings);
      if (!row) return null;
      return {
        id: row.id,
        matchId: row.match_id,
        cycle: row.cycle,
        innings: row.innings,
        summary: row.summary_text,
        highlights: JSON.parse(row.highlights_json),
        createdAt: row.created_at,
      };
    },
    getCycleSummaries(matchId, cycle) {
      return stmts.getCycleSummaries.all(matchId, cycle).map((row) => ({
        id: row.id,
        matchId: row.match_id,
        cycle: row.cycle,
        innings: row.innings,
        summary: row.summary_text,
        highlights: JSON.parse(row.highlights_json),
        createdAt: row.created_at,
      }));
    },
    saveInningsSummary({ matchId, cycle, innings, summary, highlights }) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

  // Safe migration if upgrading an existing local SQLite file
  const ballCols = db.prepare('PRAGMA table_info(balls)').all().map((c) => c.name);
  if (!ballCols.includes('shot_meta_json')) {
    db.exec('ALTER TABLE balls ADD COLUMN shot_meta_json TEXT');
  }
      stmts.insertInningsSummary.run(
        id,
        matchId,
        cycle,
        innings,
        summary,
        JSON.stringify(highlights),
        now
      );
      return { id, matchId, cycle, innings, summary, highlights, createdAt: now };
    },
  };
}
