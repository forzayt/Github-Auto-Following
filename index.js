import 'dotenv/config';
import fs from 'fs';

const TOKEN = process.env.GITHUB_TOKEN;
const BASE = "https://api.github.com";

if (!TOKEN) {
  console.error("❌ Missing GITHUB_TOKEN in .env");
  process.exit(1);
}

const HEADERS = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: "application/vnd.github+json"
};

// ---- config ----
const TARGET_USER = "torvalds";
const PAGES_TO_FETCH = 1;     // keep small
const SAMPLE_SIZE = 10;       // safe sample
const FOLLOW_DELAY = 15000;   // 15 sec (important)
const LOG_FILE = "./experiment_log.json";

// ---- helpers ----
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function safeFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: HEADERS,
    ...options
  });

  // debug useful errors
  if (!res.ok) {
    const text = await res.text();
    console.error(`HTTP ${res.status} → ${url}`);
    console.error(text);
  }

  return res;
}

async function getMe() {
  const res = await safeFetch(`${BASE}/user`);
  if (!res.ok) throw new Error("Auth failed");

  const data = await res.json();
  return data.login;
}

async function fetchFollowers(page) {
  const res = await safeFetch(
    `${BASE}/users/${TARGET_USER}/followers?per_page=100&page=${page}`
  );

  if (!res.ok) throw new Error("Failed to fetch followers");

  return res.json();
}

async function getUserDetails(username) {
  const res = await safeFetch(`${BASE}/users/${username}`);
  if (!res.ok) return null;

  return res.json();
}

async function followUser(username) {
  const res = await safeFetch(
    `${BASE}/user/following/${username}`,
    { method: "PUT" }
  );

  return res.status;
}

// ---- main ----
async function run() {
  const me = await getMe();
  console.log("✅ Logged in as:", me);

  let followers = [];

  // fetch followers
  for (let page = 1; page <= PAGES_TO_FETCH; page++) {
    console.log(`📥 Fetching page ${page}`);
    const data = await fetchFollowers(page);
    followers.push(...data);
    await sleep(2000);
  }

  console.log(`👥 Total fetched: ${followers.length}`);

  // follow active users immediately
  let followedCount = 0;
  const log = [];
  console.log(`� Starting process: Will follow up to ${SAMPLE_SIZE} active users...`);

  for (let i = 0; i < followers.length; i++) {
    if (followedCount >= SAMPLE_SIZE) break;

    const f = followers[i];
    console.log(`🔍 [${i + 1}/${followers.length}] Checking ${f.login}...`);
    
    const details = await getUserDetails(f.login);

    if (details && details.public_repos > 0) {
      console.log(`✨ ${f.login} is active (${details.public_repos} repos). Following...`);
      
      const status = await followUser(f.login);
      followedCount++;

      console.log(`[${followedCount}/${SAMPLE_SIZE}] ➡️ Follow ${f.login}: ${status}`);

      log.push({
        user: f.login,
        repos: details.public_repos,
        status,
        followed_at: new Date().toISOString()
      });

      if (followedCount < SAMPLE_SIZE) {
        console.log(`😴 Sleeping for ${FOLLOW_DELAY / 1000}s before next check...`);
        await sleep(FOLLOW_DELAY);
      }
    } else {
      console.log(`⏭️ ${f.login} skipped (no public repos or error).`);
      await sleep(1000); // short sleep to avoid hitting rate limits too fast
    }
  }

  console.log(`🏁 Finished! Followed ${followedCount} users.`);
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));
  console.log("💾 Log saved:", LOG_FILE);
}

// ---- execute ----
(async () => {
  try {
    await run();
  } catch (err) {
    console.error("❌ Fatal error:", err.message);
  }
})();