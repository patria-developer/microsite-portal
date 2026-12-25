// bun src/cli.ts set-password <email>, with the new password in NEW_PASSWORD.
import { existsSync } from "node:fs";
import { dataDirOf } from "./config";
import { databasePath, findUserByEmail, logActivity, openDatabase, write } from "./db";
import { checkPassword } from "./rules/account";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [command, email, ...rest] = process.argv.slice(2);
if (command !== "set-password" || !email || rest.length) fail("Usage: NEW_PASSWORD=... bun src/cli.ts set-password <email>");
const password = process.env.NEW_PASSWORD ?? "";
const check = checkPassword(password);
if (!check.ok) fail(`NEW_PASSWORD: ${check.message}`);

const dataDir = dataDirOf(process.env);
if (!existsSync(databasePath(dataDir))) fail(`There is no portal database in ${dataDir}. Set DATA_DIR.`);
const db = openDatabase(dataDir);
const hash = await Bun.password.hash(password);
const changed = write(db, () => {
  const user = findUserByEmail(db, email.trim());
  if (!user) return null;
  db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, user.id);
  db.query("DELETE FROM sessions WHERE user_id = ?").run(user.id);
  logActivity(db, { actor: "command line", action: "password-changed", detail: user.email });
  return user.email;
});
db.close();
if (!changed) fail(`No account has the email ${email}.`);
console.log(`The password of ${changed} is changed. Its sessions have ended.`);
