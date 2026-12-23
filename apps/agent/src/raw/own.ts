/**
 * The person's own Firebase project as the destination of complete recordings (spec 0109). The link
 * and the session stay on this computer, in the state directory; the password is typed once, used to
 * sign in to that project, and discarded.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { v2 as dp } from "@muonhub/data-provider";
import type { AgentConfig } from "../config.js";
import { createFileCredentialStore } from "../sync/credentials.js";

const LinkSchema = z.strictObject({ apiKey: z.string().min(10), projectId: z.string().min(5) });

type Config = Pick<AgentConfig, "stateDir" | "firebase">;
const linkPath = (c: Config): string => join(c.stateDir, "own-storage.json");
const credentialsOf = (c: Config) =>
  createFileCredentialStore(join(c.stateDir, "own-storage-credentials"));

function open(c: Config, link: z.infer<typeof LinkSchema>): dp.OwnStorage {
  const e = c.firebase?.emulators;
  return dp.connectOwnStorage({
    ...link,
    ...(e?.auth === undefined || e.firestore === undefined
      ? {}
      : { emulators: { auth: e.auth, firestore: e.firestore } }),
  });
}

const DAMAGED = "own storage: its link file cannot be read; connect it again";

/** The saved link; null when it cannot be read. */
function readLink(c: Config): z.infer<typeof LinkSchema> | null {
  try {
    return LinkSchema.parse(JSON.parse(readFileSync(linkPath(c), "utf8")));
  } catch {
    return null;
  }
}

/**
 * The connected project, or null when recordings go to MuonHub. Signs in at the first upload. With a
 * damaged link the pieces wait on this computer: they never go to MuonHub, which the person did not
 * choose, and recording is not affected.
 */
export function loadOwnStorage(c: Config): Pick<dp.OwnStorage, "putRawPiece"> | null {
  if (!existsSync(linkPath(c))) return null;
  const link = readLink(c);
  if (link === null) return { putRawPiece: () => Promise.reject(new Error(DAMAGED)) };
  const own = open(c, link);
  return {
    async putRawPiece(upload) {
      if (own.uid() === null) {
        const token = credentialsOf(c).read();
        if (token === null) throw new Error("own storage: connect it again");
        await own.restore(token);
      }
      return own.putRawPiece(upload);
    },
  };
}

const USAGE = [
  "usage: muonhub-agent own-storage connect --project <id> --api-key <key> --email <email>",
  "       muonhub-agent own-storage <status|disconnect>",
  "the password is asked for (or read from the standard input) and never stored",
].join("\n");

/** One line of the standard input; on a terminal, what is typed is not shown. */
async function readPassword(): Promise<string> {
  const terminal = process.stdin.isTTY;
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal });
  if (terminal) {
    process.stdout.write("Password of that account in your project: ");
    (rl as unknown as { _writeToOutput: () => void })._writeToOutput = () => undefined;
  }
  const line = await new Promise<string>((resolve) => {
    rl.once("line", resolve);
    rl.once("close", () => {
      resolve("");
    });
  });
  rl.close();
  if (terminal) process.stdout.write("\n");
  return line;
}

export async function runOwnStorage(
  args: readonly string[],
  d: { config: Config; print: (line: string) => void; password?: () => Promise<string> },
): Promise<number> {
  const { config, print } = d;
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args[i + 1];
  };
  switch (args[0]) {
    case "status": {
      if (!existsSync(linkPath(config))) {
        print("complete recordings go to MuonHub");
        return 0;
      }
      const link = readLink(config);
      print(link === null ? DAMAGED : `complete recordings go to your project ${link.projectId}`);
      return link === null ? 1 : 0;
    }
    case "disconnect":
      rmSync(linkPath(config), { force: true });
      credentialsOf(config).clear();
      print("disconnected: restart the agent; what is already in your project stays there");
      return 0;
    case "connect": {
      const link = LinkSchema.safeParse({
        apiKey: flag("--api-key"),
        projectId: flag("--project"),
      });
      const email = flag("--email");
      if (!link.success || email === undefined) {
        print(USAGE);
        return 2;
      }
      const own = open(config, link.data);
      try {
        const { uid } = await own.signIn(email, await (d.password ?? readPassword)());
        try {
          // Proves that the rules of the project let this account in, before anything is saved.
          await own.listRawPieces("connection-check");
        } catch (error) {
          if (!(error instanceof dp.DataProviderError) || error.code !== "permission-denied")
            throw error;
          print(`your project refuses this account: add the user id ${uid} to its Firestore rules`);
          return 1;
        }
      } catch (error) {
        print(`not connected: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
      }
      const token = own.getRefreshToken();
      if (token === null) {
        print("not connected: the project gave no session");
        return 1;
      }
      credentialsOf(config).write(token);
      writeFileSync(linkPath(config), JSON.stringify(link.data), { mode: 0o600 });
      print(`connected to ${link.data.projectId}: restart the agent to use it`);
      return 0;
    }
    default:
      print(USAGE);
      return 2;
  }
}
