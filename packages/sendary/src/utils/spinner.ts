import readline from 'node:readline';
import { ansi } from './ansi';

const stream = process.stdout;
const defaultSpinner = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'].map((item) =>
  ansi.cyan(item),
);

interface SpinnerOptions {
  spinner?: string[];
  tick?: number;
  message?: string;
}

class Spinner {
  tick: number;

  spinner: string[];

  message: string;

  processor: ReturnType<typeof setInterval>;

  constructor(opts: SpinnerOptions = {}) {
    this.tick = opts.tick || 50;
    this.spinner = opts.spinner || defaultSpinner;
    this.message = opts.message || '';
  }

  clearLine(): this {
    if (stream.isTTY) {
      readline.clearLine(stream, 0);
      readline.cursorTo(stream, 0);
    }

    return this;
  }

  start(): this {
    if (!stream.isTTY) {
      return this;
    }

    let index = 0;

    this.processor = setInterval(() => {
      this.clearLine();
      stream.write(`${this.spinner[index % this.spinner.length]} ${this.message}`);
      index += 1;
    }, this.tick);

    return this;
  }

  stop(message: string = ''): this {
    if (this.processor) {
      clearInterval(this.processor);
      this.processor = undefined as any;
      this.clearLine();
      if (message) stream.write(`${message}\n`);
    } else if (!stream.isTTY && message) {
      stream.write(`${message}\n`);
    }

    return this;
  }

  edit(message: string): this {
    this.message = message;

    return this;
  }
}

function spinner(options?: SpinnerOptions) {
  return new Spinner(options);
}

export { Spinner, spinner, SpinnerOptions };
