BEGIN;
CREATE TABLE IF NOT EXISTS accounts (
 id text primary key, email text unique not null, pass text not null, verified boolean default false,
 space text unique, verifier text, plan text not null default 'Free', paid_until timestamptz,
 created timestamptz default now()
);
CREATE TABLE IF NOT EXISTS challenges(
 owner text references accounts on delete cascade, purpose text, digest text not null, expires timestamptz not null,
 primary key(owner,purpose)
);
CREATE TABLE IF NOT EXISTS devices(
 owner text references accounts on delete cascade, id text, label text not null, platform text not null,
 seen timestamptz default now(), revoked boolean not null default false, relay boolean not null default false,
 primary key(owner,id)
);
CREATE TABLE IF NOT EXISTS sessions(
 digest text primary key, owner text, device text, expires timestamptz,
 foreign key(owner,device) references devices on delete cascade
);
CREATE TABLE IF NOT EXISTS events(
 seq bigserial primary key, owner text references accounts on delete cascade, eid text not null, kind text not null, payload text not null,
 created timestamptz default now(), unique(owner,eid)
);
CREATE INDEX IF NOT EXISTS cloud_stream ON events(owner,kind,seq);
CREATE TABLE IF NOT EXISTS snapshots(
 id text primary key, owner text references accounts on delete cascade, stamp timestamptz default now(), payload text not null
);
CREATE TABLE IF NOT EXISTS commands(
 owner text references accounts on delete cascade, id text, sender text not null, target text not null, payload text not null, expires timestamptz not null,
 status text default 'pending', primary key(owner,id)
);
CREATE TABLE IF NOT EXISTS tickets(
 id text primary key, owner text references accounts on delete cascade, body text not null, reply text, created timestamptz default now()
);
CREATE TABLE IF NOT EXISTS usage(
 owner text references accounts on delete cascade, device text, month text, micros bigint not null, primary key(owner,device,month)
);
CREATE TABLE IF NOT EXISTS purchases(
 id text primary key, owner text references accounts on delete cascade, plan text not null, reference text unique, created timestamptz default now()
);
COMMIT;
