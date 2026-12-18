-- Control state changes increment version. Participant writes only increment revision,
-- so simultaneous submissions do not invalidate one another.
CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL CHECK (json_valid(data)),
  snapshot TEXT CHECK (snapshot IS NULL OR json_valid(snapshot))
);

CREATE TABLE limits (
  key TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  hits INTEGER NOT NULL
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  room TEXT REFERENCES rooms(code) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('host', 'screen', 'participant', 'ticket')),
  team INTEGER,
  expires INTEGER NOT NULL
);
CREATE INDEX active_sessions ON sessions(room,role,expires);

CREATE TABLE recorders (
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  team INTEGER NOT NULL,
  secret TEXT NOT NULL,
  holder TEXT,
  PRIMARY KEY(room, team)
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  activity TEXT NOT NULL,
  team INTEGER NOT NULL,
  owner TEXT NOT NULL,
  slot INTEGER NOT NULL,
  review TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  changed INTEGER NOT NULL,
  UNIQUE (room,activity,owner,slot)
);

-- A per-agenda digest enforces one editable row without a reusable voter ID.
CREATE TABLE ballots (
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  activity TEXT NOT NULL,
  voter TEXT NOT NULL,
  team INTEGER NOT NULL,
  choices TEXT NOT NULL CHECK (json_valid(choices)),
  PRIMARY KEY (room,activity,voter)
);

CREATE TABLE requests (
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  activity TEXT NOT NULL,
  sender TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  id TEXT NOT NULL,
  PRIMARY KEY (room,activity,sender,id)
);
