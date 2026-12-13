import { createOpenAI } from "@ai-sdk/openai";
import { streamText, type ModelMessage } from "ai";
import { createArtifactRoute } from "netra-engine/server";

export const dynamic = "force-dynamic";

// Any AI SDK provider works. Set MODEL_API_KEY and MODEL_ID in your environment.
const provider = createOpenAI({ apiKey: process.env.MODEL_API_KEY });

export const POST = createArtifactRoute({
  options: {
    generateTextStream: ({ system, messages, temperature, abortSignal }) =>
      streamText({
        model: provider(process.env.MODEL_ID ?? "gpt-6-luna"),
        system,
        messages: messages as ModelMessage[],
        temperature,
        abortSignal,
      }).textStream,
    allowScripts: true,
    followUps: true,
  },
});
