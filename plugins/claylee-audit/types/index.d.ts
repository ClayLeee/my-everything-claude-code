export type JobView = {
  id: string;
  kind: string;
  lane: string | null;
  state: "queued" | "running" | "done";
  status?: string;
  items?: number;
  startedAt?: number;
  durationMs?: number;
  problems?: string[];
};

export type RunView = {
  runId: string;
  scope: string;
  batch: string;
  state: "running" | "done" | "stopped";
  stopReason?: string;
  pid?: number;
  startedAt: number;
  updatedAt: number;
  jobs: JobView[];
  dir: string;
  seenAt: number;
};

declare module "claude-code" {
  interface PluginState {
    "claylee-audit": {
      run: RunView | null;
    };
  }
}
