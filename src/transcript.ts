import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AssistantMessageComponent, UserMessageComponent } from "@earendil-works/pi-coding-agent";
import { stamp } from "@prjct.app/pi-tui-kit";

/**
 * The transcript as a quiet chat: "u. 16:18" over each message, "p. 16:22"
 * over Pi's prose, and one blank line between them.
 *
 * Pi has no option for either. Extensions share the host's classes, so the
 * message components' render is wrapped once; if their shape changes, the
 * lines pass through untouched.
 */

const PATCHED = Symbol.for("pi-ui.transcript");
const SHELL_MARK = /\x1b\]133;[A-Z]\x07/g;
const SGR = /\x1b\[[0-9;]*m/g;

type Lines = (width: number) => string[];
type Patchable = { render: Lines; [PATCHED]?: true };
type Message = { role: string; timestamp?: number; content: unknown };
type UserView = { text?: string; outputPad?: number };
type AssistantView = { lastMessage?: Message; outputPad?: number };

const blank = (line: string) => !line.replace(SHELL_MARK, "").replace(SGR, "").trim();
const marks = (line: string) => line.match(SHELL_MARK)?.join("") ?? "";
const textOf = (content: unknown): string => typeof content === "string"
	? content
	: Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => part.text).join("") : "";

const transcriptUi = { ui: undefined as ExtensionContext["ui"] | undefined, on: true };

/** Switch the stamps on or off; messages drawn after this follow it. */
export function setTranscript(on: boolean): void {
	transcriptUi.on = on;
}

const visible = (line: string) => line.replace(SHELL_MARK, "").replace(SGR, "").trim();
const THINKING = /^Thinking(?:\.{3}|…)$/;
let thinkingShown = false;
let paintOpen = false;

function beginPaint(): void {
	if (paintOpen) return;
	paintOpen = true;
	thinkingShown = false;
	queueMicrotask(() => {
		paintOpen = false;
	});
}

export function resetRepeatedThinking(): void {
	thinkingShown = false;
}


export function presentThinking(
	lines: string[],
	theme: { fg(color: string, text: string): string } | undefined,
	pad: number,
	stampLine: string | undefined,
): string[] {
	const placeholder = lines.some((line) => THINKING.test(visible(line)));
	if (!placeholder) return lines;
	const body = lines.filter((line) => !THINKING.test(visible(line)));
	const tight: string[] = [];
	for (const line of body) {
		if (blank(line) && tight.length > 0 && blank(tight[tight.length - 1]!)) continue;
		tight.push(line);
	}
	while (tight.length > 1 && blank(tight[tight.length - 1]!)) tight.pop();
	const note = theme ? theme.fg("dim", "·") + " " + theme.fg("muted", "thinking") : "· thinking";
	const prose = tight.some((line) => !blank(line));
	if (stampLine) {
		const head = " ".repeat(pad) + stampLine + "  " + note;
		if (!prose) return [head];
		return withNote(tight, head);
	}
	return withNote(tight, " ".repeat(pad) + note);
}

function withNote(lines: string[], head: string): string[] {
	if (!lines.some((line) => !blank(line))) return [head];
	const opens = lines.length > 0 && blank(lines[0]!);
	const rest = opens ? lines.slice(1) : lines;
	return opens ? [lines[0]!, head, ...rest] : [head, ...rest];
}

export function simplifyRepeatedThinking(lines: string[]): string[] {
	beginPaint();
	const kept: string[] = [];
	for (const line of lines) {
		if (!THINKING.test(visible(line))) {
			kept.push(line);
			continue;
		}
		if (thinkingShown) continue;
		thinkingShown = true;
		kept.push(line);
	}
	if (kept.every(blank)) return [];
	return kept;
}

const sent = new Map<string, number[]>();
const seen = new Map<string, number>();
const called = new Map<string, number>();
const userTimes = new WeakMap<object, number>();

function index(ctx: ExtensionContext): void {
	sent.clear();
	seen.clear();
	called.clear();
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type === "message") remember(entry.message as Message);
	}
}

function remember(message: Message): void {
	if (!message.timestamp) return;
	if (message.role === "user") {
		const text = textOf(message.content);
		sent.set(text, [...(sent.get(text) ?? []), message.timestamp]);
	}
	if (message.role === "assistant" && Array.isArray(message.content)) {
		for (const part of message.content) if (part?.type === "toolCall") called.set(part.id, message.timestamp);
	}
}

function userTime(view: UserView & object): number {
	const known = userTimes.get(view);
	if (known) return known;
	const text = view.text ?? "";
	const position = seen.get(text) ?? 0;
	seen.set(text, position + 1);
	const at = sent.get(text)?.[position] ?? Date.now();
	userTimes.set(view, at);
	return at;
}

/** When Pi made a tool call, from the session when it is known. */
export function callTime(toolCallId: string): number | undefined {
	return called.get(toolCallId);
}

function wrap(target: unknown, next: (this: any, lines: string[]) => string[]): void {
	const proto = (target as { prototype?: Patchable } | undefined)?.prototype;
	if (!proto || typeof proto.render !== "function" || proto[PATCHED]) return;
	const render = proto.render;
	proto.render = function (this: any, width: number): string[] {
		return next.call(this, render.call(this, width));
	};
	proto[PATCHED] = true;
}

export default function transcript(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		resetRepeatedThinking();
		if (ctx.mode !== "tui") return;
		transcriptUi.ui = ctx.ui;
		index(ctx);
	});
	pi.on("session_tree", (_event, ctx) => index(ctx));
	pi.on("message_end", (event) => {
		const message = event.message as Message;
		if (message.role === "user") resetRepeatedThinking();
		remember(message);
	});

	// A user message is drawn between a blank line above and below, and the
	// chat adds another before it. Both pads go; the stamp takes the top one.
	wrap(UserMessageComponent, function (this: UserView & object, lines) {
		resetRepeatedThinking();
		const theme = transcriptUi.ui?.theme;
		if (!transcriptUi.on || !theme || lines.length < 3 || !blank(lines[0]!) || !blank(lines[lines.length - 1]!)) return lines;
		const body = lines.slice(1, -1);
		body[body.length - 1] += marks(lines[lines.length - 1]!);
		const head = `${marks(lines[0]!)}${" ".repeat(this.outputPad ?? 1)}${stamp(theme, "u", userTime(this))}`;
		return [head, ...body];
	});

	// Pi's prose opens with one blank line; the stamp goes right under it.
	wrap(AssistantMessageComponent, function (this: AssistantView, lines) {
		const simplified = simplifyRepeatedThinking(lines);
		if (simplified.length === 0) return [];
		const theme = transcriptUi.ui?.theme;
		const message = this.lastMessage;
		const pad = this.outputPad ?? 1;
		const prose = textOf(message?.content).trim();
		const stampLine = transcriptUi.on && theme && message?.timestamp ? stamp(theme, "p", message.timestamp) : undefined;
		const presented = presentThinking(simplified, theme, pad, stampLine);
		if (presented !== simplified) return presented;
		if (!stampLine || simplified.length < 2 || !blank(simplified[0]!) || !prose) return simplified;
		return [simplified[0]!, " ".repeat(pad) + stampLine, ...simplified.slice(1)];
	});
}
