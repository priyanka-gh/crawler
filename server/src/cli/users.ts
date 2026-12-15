// Manage who can sign in. Run with: npm run users -- <command> [name]
import { loadConfig } from "../config.ts";
import { openDatabase } from "../db.ts";
import { hashToken, newToken, UserStore } from "../users/store.ts";

const USAGE = `Manage access tokens.

  npm run users -- add <name>      Create a user and print their token
  npm run users -- rotate <name>   Replace a user's token (the old one stops working)
  npm run users -- revoke <name>   Stop a user's token from working
  npm run users -- list            List users
  npm run users -- key <name>      Make a token for a hosted server's CRAWLER_USERS
                                   setting (doesn't touch the local database)

Tokens are shown once. Only a hash is stored, so a lost token can't be
recovered: rotate it instead.`;

const [command, name] = process.argv.slice(2);

function requireName(): string {
  if (!name?.trim()) {
    console.error(`Give a name, for example: npm run users -- ${command} alex`);
    process.exit(1);
  }
  return name.trim();
}

if (command === "key") {
  const who = requireName();
  if (/[:,]/.test(who)) {
    console.error("Names can't contain a colon or a comma.");
    process.exit(1);
  }
  const token = newToken();
  printToken(who, token);
  console.log(
    `Add this to the server's CRAWLER_USERS setting (separate people with commas):\n`,
  );
  console.log(`  ${who}:${hashToken(token)}\n`);
  process.exit(0);
}

const config = loadConfig();
const db = await openDatabase(config.databasePath, config.databaseAuthToken);
const users = new UserStore(db);

function printToken(who: string, token: string) {
  console.log(
    `Access token for ${who} (shown once, give it to them privately):\n`,
  );
  console.log(`  ${token}\n`);
}

try {
  switch (command) {
    case "add": {
      const who = requireName();
      try {
        printToken(who, (await users.add(who)).token);
      } catch (error) {
        if (String(error).includes("UNIQUE")) {
          console.error(
            `A user called ${who} already exists. To give them a new token: npm run users -- rotate ${who}`,
          );
          process.exitCode = 1;
        } else throw error;
      }
      break;
    }
    case "rotate": {
      const who = requireName();
      const token = await users.rotate(who);
      if (token) printToken(who, token);
      else {
        console.error(`No user called ${who}.`);
        process.exitCode = 1;
      }
      break;
    }
    case "revoke": {
      const who = requireName();
      if (await users.revoke(who)) console.log(`Revoked ${who}'s token.`);
      else {
        console.error(`No active user called ${who}.`);
        process.exitCode = 1;
      }
      break;
    }
    case "list": {
      const all = await users.list();
      if (all.length === 0)
        console.log("No users yet. Add one with: npm run users -- add <name>");
      for (const user of all) {
        const state = user.revokedAt
          ? `revoked ${user.revokedAt.slice(0, 10)}`
          : "active";
        console.log(
          `${user.name.padEnd(24)} ${state.padEnd(20)} added ${user.createdAt.slice(0, 10)}`,
        );
      }
      break;
    }
    default:
      console.log(USAGE);
      if (command && command !== "help") process.exitCode = 1;
  }
} finally {
  db.close();
}
