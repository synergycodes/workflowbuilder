import { NoObjectGeneratedError, Output, ToolChoiceViolationError, generateText, jsonSchema, stepCountIs } from 'ai';

import {
  type ExecutionContext,
  type LoggerPort,
  NodeExecutionError,
  PermanentNodeExecutionError,
  TransientNodeExecutionError,
  resolveTemplate,
} from '@workflow-builder/execution-core';

import type { AiAgentNode } from '../domain/ai-studio-nodes';
import { createWebSearchTool, resolveWebSearchConfig } from '../tools/web-search';
import { classifyProviderError } from './provider-error';

// The whole loop runs in one Activity, so a retry repeats every step: ./ai-agent-tool-loop-activity.decision-log.md
const MAX_TOOL_STEPS = 4;

type AiAgentDeps = {
  model: Parameters<typeof generateText>[0]['model'];
  logger?: LoggerPort;
  keenableApiKey?: string;
  tavilyApiKey?: string;
};

// The backend passes node config through unvalidated; strict mode needs an object at the schema root.
function isObjectSchema(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && 'type' in value && value.type === 'object'
  );
}

export async function executeAiAgent(node: AiAgentNode, context: ExecutionContext, deps: AiAgentDeps) {
  const { outputSchema } = node.config;
  if (outputSchema != null && !isObjectSchema(outputSchema)) {
    throw new PermanentNodeExecutionError(
      'output_schema_invalid',
      'outputSchema must be a JSON Schema of type "object"',
    );
  }

  const resolvedPrompt = resolveTemplate(node.config.systemPrompt, context);

  const previousOutputs = Object.entries(context.nodeOutputs);
  let userPrompt = 'Execute.';

  if (previousOutputs.length > 0) {
    const parts = previousOutputs.map(([nodeId, output]) => {
      let text: string;
      if (typeof output === 'string') {
        text = output;
      } else if (typeof output === 'object' && output !== null) {
        const object = output as Record<string, unknown>;
        text =
          typeof object['response'] === 'string'
            ? object['response']
            : typeof object['input'] === 'string'
              ? object['input']
              : JSON.stringify(output);
      } else {
        text = JSON.stringify(output);
      }
      return `[${nodeId}]:\n${text}`;
    });
    userPrompt = `Here is the context from previous steps:\n\n${parts.join('\n\n')}`;
  }

  const webSearch = node.config.webSearch === true ? resolveWebSearchConfig(deps) : undefined;
  const tools = webSearch ? { webSearch: createWebSearchTool(webSearch) } : undefined;

  const call = {
    model: deps.model,
    // Temporal's activity retry policy owns retries; SDK retries on top would
    // multiply model calls (up to 3x per activity attempt).
    maxRetries: 0,
    system: resolvedPrompt,
    prompt: userPrompt,
    // The AI SDK runs the tool call/execute/continue loop internally up to this many steps.
    ...(tools
      ? {
          tools,
          stopWhen: stepCountIs(MAX_TOOL_STEPS),
          // The last allowed step may not call a tool, so the loop ends on an answer.
          prepareStep: ({ stepNumber }: { stepNumber: number }) =>
            stepNumber === MAX_TOOL_STEPS - 1 ? { toolChoice: 'none' as const } : undefined,
        }
      : {}),
  };

  try {
    if (outputSchema == null) {
      const result = await generateText(call);
      return { output: { response: result.text } };
    }

    // Forwarded as-is, and the answer is not validated: only an endpoint that honours json_schema enforces the shape.
    const result = await generateText({ ...call, output: Output.object({ schema: jsonSchema(outputSchema) }) });
    // Transient gets the same attempts as unclassified, and its code reaches `node_failed`.
    if (result.finishReason !== 'stop') throw structuredOutputIncomplete(result.finishReason);
    return { output: result.output };
  } catch (error) {
    const finishReason = outputSchema == null ? undefined : earlyFinishReason(error);
    const failure =
      finishReason === undefined ? classifyProviderError(error) : structuredOutputIncomplete(finishReason, error);
    // executionId joins this line to its node_failed event.
    const message = error instanceof Error ? error.message : String(error);
    deps.logger?.error('llm call failed', {
      workflowId: context.workflowId,
      executionId: context.executionId,
      nodeId: node.id,
      error: { message, ...(failure instanceof NodeExecutionError ? { code: failure.code } : {}) },
    });
    throw failure;
  }
}

function structuredOutputIncomplete(finishReason: string, cause?: unknown): TransientNodeExecutionError {
  return new TransientNodeExecutionError(
    'structured_output_incomplete',
    `The model stopped before a structured answer (finish reason: ${finishReason})`,
    cause === undefined ? undefined : { cause },
  );
}

function earlyFinishReason(error: unknown): string | undefined {
  if (!NoObjectGeneratedError.isInstance(error) && !ToolChoiceViolationError.isInstance(error)) return undefined;
  return error.finishReason === 'stop' ? undefined : error.finishReason;
}
