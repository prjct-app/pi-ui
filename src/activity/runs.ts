export type RunNote = {
	id: string;
	signature: string;
	failed: boolean;
	expanded: boolean;
	calls?: number;
	seconds?: number;
};

const order: string[] = [];
const notes = new Map<string, RunNote>();

export function resetRuns(): void {
	order.length = 0;
	notes.clear();
}

export function noteRun(run: RunNote): void {
	if (!notes.has(run.id)) order.push(run.id);
	notes.set(run.id, run);
}

export function breakRuns(): void {
	const id = `break-${order.length}-${Date.now()}`;
	noteRun({ id, signature: id, failed: true, expanded: false });
}

export type RunPlace = {
	lead: boolean;
	count: number;
	calls: number[];
	seconds: number[];
};

const alone = (run: RunNote | undefined): RunPlace => ({
	lead: true,
	count: 1,
	calls: run?.calls === undefined ? [] : [run.calls],
	seconds: run?.seconds === undefined ? [] : [run.seconds],
});

export function runPlace(id: string): RunPlace {
	const me = notes.get(id);
	if (!me || me.expanded || me.failed) return alone(me);
	const index = order.indexOf(id);
	let head = index;
	for (let i = index - 1; i >= 0; i--) {
		const prev = notes.get(order[i]!)!;
		if (prev.expanded || prev.failed || prev.signature !== me.signature) break;
		head = i;
	}
	if (order[head] !== id) return { lead: false, count: 0, calls: [], seconds: [] };
	const calls: number[] = [];
	const seconds: number[] = [];
	let count = 0;
	for (let i = head; i < order.length; i++) {
		const next = notes.get(order[i]!)!;
		if (i > head && (next.expanded || next.failed || next.signature !== me.signature)) break;
		count += 1;
		if (next.calls !== undefined) calls.push(next.calls);
		if (next.seconds !== undefined) seconds.push(next.seconds);
	}
	return { lead: true, count, calls, seconds };
}

export function hasProse(content: unknown): boolean {
	return Array.isArray(content) && content.some((part) => part?.type === "text" && typeof part.text === "string" && part.text.trim() !== "");
}

export type SeedEntry = {
	type?: string;
	message?: { role?: string; content?: unknown };
};

export function seedRuns(entries: readonly SeedEntry[]): void {
	resetRuns();
	let boundary = 0;
	for (const entry of entries) {
		if (entry.type !== "message" || !entry.message) continue;
		if (entry.message.role === "user") {
			const id = "break-" + boundary;
			boundary += 1;
			noteRun({ id, signature: id, failed: true, expanded: false });
			continue;
		}
		if (entry.message.role !== "assistant" || !Array.isArray(entry.message.content)) continue;
		for (const part of entry.message.content) {
			if (!part || typeof part !== "object") continue;
			const block = part as { type?: string; id?: string; text?: string };
			if (block.type === "text" && block.text?.trim()) {
				const id = "break-" + boundary;
				boundary += 1;
				noteRun({ id, signature: id, failed: true, expanded: false });
				continue;
			}
			if (block.type !== "toolCall" || !block.id) continue;
			noteRun({ id: block.id, signature: "pending:" + block.id, failed: false, expanded: false });
		}
	}
}
