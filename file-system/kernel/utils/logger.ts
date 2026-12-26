export enum LogLevel {
  Off = 0,
  Warn = 4,
  Notice = 5,
  Info = 6,
  Debug = 7,
  All = 10,
}

class Logger {
  level: LogLevel;

  constructor(level: LogLevel = LogLevel.Off) {
    this.level = level;
  }

  setLevel(level: LogLevel) {
    this.level = level;
  }

  log(...content: any) {
    if (this.level >= LogLevel.All) console.log(...content);
  }
}

export const logger = new Logger();
