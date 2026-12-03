export type ClientAction =
  | { type: "open_url"; url: string; label: string }
  | { type: "timer"; seconds: number; label: string }
  | { type: "show_project"; id: number; title: string }
  | { type: "refresh" }
  | { type: "diagnostics" };

export type ToolResult = { text: string; actions?: ClientAction[] };

export type JarvisContext = { tz: string };

export type JarvisResponse = {
  reply: string;
  actions: ClientAction[];
  mode: "llm" | "local";
};
