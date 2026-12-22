/**
 * CanChecker - Dry-run command checker
 *
 * Provides API for checking if commands CAN be executed without actually executing them.
 * Commands receive dispatch=undefined to indicate dry-run mode.
 *
 * @example
 * // Check single command
 * if (editor.can().toggleBold()) {
 *   // Bold can be applied
 * }
 *
 * // Check command chain
 * if (editor.can().chain().toggleBold().toggleItalic().run()) {
 *   // Both commands can be executed
 * }
 */
import type { EditorState, Transaction } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import type {
  CommandProps,
  ChainFailure,
  CommandMap,
  CanCommands,
  CanChainedCommands,
  SingleCommands,
  ChainedCommands,
} from './types/Commands.js';
import { buildCommandProps, pendingState } from './commandPropsBuilder.js';
import { markPreview, mixesHistoryWithEdits } from './helpers/chainPreview.js';

/**
 * Editor interface for CanChecker
 */
export interface CanCheckerEditor {
  readonly view: EditorView;
  readonly state: EditorState;
  readonly isDestroyed: boolean;
}

/**
 * Options for creating a CanChecker
 */
export interface CanCheckerOptions {
  editor: CanCheckerEditor;
  rawCommands: CommandMap;
  /** Function to create a ChainBuilder for chain() within commands */
  createChainBuilder: () => ChainedCommands;
  /**
   * Optional callback when an unknown command is accessed
   * Useful for debugging - called with command name and context
   */
  onUnknownCommand?: (name: string, context: 'single' | 'chain') => void;
}

/**
 * Checks if commands can be executed (dry-run mode)
 *
 * Uses JavaScript Proxy to dynamically generate command methods.
 * Each command is executed with dispatch=undefined.
 */
class Preview {
  private readonly base: Transaction | undefined;
  private readonly editor: CanCheckerEditor;
  private readonly rawCommands: CommandMap;
  private readonly createChainBuilder: (() => ChainedCommands) | undefined;
  private readonly onUnknownCommand: ((name: string, context: 'single' | 'chain') => void) | undefined;

  constructor(options: Omit<CanCheckerOptions, 'createChainBuilder'> & {
    createChainBuilder?: () => ChainedCommands;
  }, base?: Transaction) {
    this.base = base;
    this.editor = options.editor;
    this.rawCommands = options.rawCommands;
    this.createChainBuilder = options.createChainBuilder;
    this.onUnknownCommand = options.onUnknownCommand;
  }

  private transaction(): Transaction {
    const state = this.editor.view.state;
    return this.base ? pendingState(state, this.base).tr : state.tr;
  }

  /**
   * Builds CommandProps for dry-run checks
   * dispatch is undefined to indicate dry-run mode
   */
  private buildDryRunProps(tr: Transaction): CommandProps {
    const { editor } = this;

    return buildCommandProps({
      editor,
      tr,
      dispatch: undefined, // Key difference: undefined for dry-run
      chain: this.createChainBuilder ?? (() => this.previewChain(tr)),
      can: () => previewCommands(editor, this.rawCommands, tr),
      commands: () => this.buildSingleCommands(tr),
    });
  }

  /**
   * Builds SingleCommands for use within can() checks
   */
  private buildSingleCommands(tr: Transaction): SingleCommands {
    const { rawCommands } = this;

    return new Proxy({} as SingleCommands, {
      get: (_, name: string) => {
        const rawCommand = rawCommands[name];
        if (!rawCommand) {
          return () => false;
        }
        return (...args: unknown[]) => {
          const props = this.buildDryRunProps(tr);
          return rawCommand(...args)(props);
        };
      },
    });
  }

  /**
   * Creates a Proxy that provides dynamic can() methods
   * Each method returns boolean indicating if command can execute
   */
  proxy(): CanCommands {
    const { editor, rawCommands } = this;

    return new Proxy({} as CanCommands, {
      get: (_, name: string) => {
        // Handle chain() method
        if (name === 'chain') {
          return () => this.chainProxy();
        }

        // Handle dynamic commands
        const rawCommand = rawCommands[name];
        if (!rawCommand) {
          this.onUnknownCommand?.(name, 'single');
          return () => false;
        }

        return (...args: unknown[]) => {
          if (editor.isDestroyed) {
            return false;
          }

          const tr = this.transaction();
          const props = this.buildDryRunProps(tr);
          return rawCommand(...args)(props);
        };
      },
    });
  }

  /**
   * Creates a chain proxy for can().chain()
   * Tracks if all commands in chain can execute
   */
  chainProxy(): CanChainedCommands {
    return this.previewChain(this.transaction());
  }

  private previewChain(tr: Transaction): ChainedCommands {
    const { editor, rawCommands } = this;
    markPreview(tr);
    let failure: ChainFailure | null = null;
    let index = 0;
    const chain = new Proxy({} as ChainedCommands, {
      get: (_, name: string) => {
        if (name === 'run') return () => !failure && !editor.isDestroyed;
        if (name === 'getFailure') return () => failure;
        if (name === 'afterCommit') return () => chain;
        const rawCommand = rawCommands[name];
        if (!rawCommand) this.onUnknownCommand?.(name, 'chain');
        return (...args: unknown[]) => {
          if (failure) return chain;
          const ready = !editor.isDestroyed && rawCommand?.(...args)(this.buildDryRunProps(tr));
          if (!ready || mixesHistoryWithEdits(tr)) failure = { command: name, args, index };
          index++;
          return chain;
        };
      },
    });
    return chain;
  }
}

/** Internal dry runs always fork the current chain and never call a live chain builder. */
export function previewCommands(editor: CanCheckerEditor, rawCommands: CommandMap, base?: Transaction): CanCommands {
  return new Preview({ editor, rawCommands }, base).proxy();
}

export class CanChecker {
  private readonly preview: Preview;

  constructor(options: CanCheckerOptions) {
    this.preview = new Preview(options);
  }

  proxy(): CanCommands {
    return this.preview.proxy();
  }

  chainProxy(): CanChainedCommands {
    return this.preview.chainProxy();
  }
}

/**
 * Creates a new CanChecker instance
 */
export function createCanChecker(options: CanCheckerOptions): CanCommands {
  const checker = new CanChecker(options);
  return checker.proxy();
}
