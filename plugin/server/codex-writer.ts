import { closeSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const writerInUse =
  "Codex 正在占用此会话。等原任务结束，退出占用它的客户端，再点「刷新原生历史」。不要删除锁文件。";

// Windows enforces the Codex byte-range lock even on a zero-length file.
// Presence alone is inconclusive. Never create, acquire or remove the lock.
export function writerWarning(id: string) {
  if (process.platform !== "win32" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    return;
  const path = join(homedir(), ".codex", "thread-writer-locks", id + ".lock");
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    readSync(fd, Buffer.alloc(1), 0, 1, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EBUSY") return writerInUse;
    // If the lock cannot be inspected the provider still enforces exclusivity.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
