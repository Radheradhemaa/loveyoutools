const TFLITE_INFO_PATTERNS = [
  /^\s*INFO:\s*Created TensorFlow Lite XNNPACK delegate for CPU\.?/i,
  /^\s*WARNING:\s*Logging before InitGoogleLogging\(\)/i,
  /^\s*I\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+\s+\d+\s+/,
];

function isBenignMediaPipeStderr(args: unknown[]): boolean {
  if (args.length === 0) return false;
  const first = typeof args[0] === "string" ? args[0] : String(args[0] ?? "");
  return TFLITE_INFO_PATTERNS.some((re) => re.test(first));
}

const GUARD_FLAG = "__mpConsoleErrorGuarded__";

/**
 * Prevents Emscripten/TFLite informational stderr messages (such as
 * "INFO: Created TensorFlow Lite XNNPACK delegate for CPU.") from being
 * emitted via console.error in both main-thread and Web Worker scopes.
 */
export function installMediaPipeLogGuard(): void {
  const scope = globalThis as Record<string, unknown>;
  if (scope[GUARD_FLAG]) return;
  scope[GUARD_FLAG] = true;

  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (isBenignMediaPipeStderr(args)) {
      return;
    }
    originalError(...args);
  };
}

/**
 * Wraps an Emscripten ModuleFactory so its printErr hook filters benign TFLite
 * INFO messages before they hit console.error.
 */
export function wrapMediaPipeModuleFactory<T>(factory: T): T {
  installMediaPipeLogGuard();
  if (typeof factory !== "function") return factory;

  return ((moduleArg: Record<string, unknown> = {}, ...rest: unknown[]) => {
    const existingPrintErr =
      typeof moduleArg.printErr === "function"
        ? (moduleArg.printErr as (...args: unknown[]) => void)
        : console.error.bind(console);

    const nextModule = {
      ...moduleArg,
      printErr: (...args: unknown[]) => {
        if (isBenignMediaPipeStderr(args)) return;
        existingPrintErr(...args);
      },
    };
    return (factory as (...a: unknown[]) => unknown)(nextModule, ...rest);
  }) as unknown as T;
}
