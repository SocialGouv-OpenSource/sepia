import type { Api, Model, AssistantMessageEventStream } from "@earendil-works/pi-ai";
interface WorkerSocket {
 on(event: string, listener: (...args: any[]) => void): unknown;
 once(event: string, listener: (...args: any[]) => void): unknown;
 write(data: string): unknown;
 destroy(): unknown;
}
export function brokerStream(model: Pick<Model<Api>, "provider" | "id" | "api" | "maxTokens">, context: { messages: readonly unknown[] }, options?: { signal?: AbortSignal; maxTokens?: number }, connect?: (target: { path: string }) => WorkerSocket): AssistantMessageEventStream;
export default function register(pi: { registerProvider(provider: unknown): void }): void;
