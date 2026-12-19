function createResolver() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}

export type Sleeper = {
  sleep: <T>(callback: () => T | PromiseLike<T>) => Promise<T>;
  wakeup: () => void;
};

function createSleeper(): Sleeper {
  const { resolve, promise } = createResolver();

  async function sleep<T>(callback: () => T | PromiseLike<T>): Promise<T> {
    await promise;
    return callback();
  }

  const wakeup = () => resolve();

  return { sleep, wakeup };
}

export class SleeperManager {
  sleepers: Sleeper[] = [];

  sleep<T>(callback: () => T | PromiseLike<T>): Promise<T> {
    const sleeper = createSleeper();
    const result = sleeper.sleep(callback);
    this.sleepers.push(sleeper);
    return result;
  }

  wakeup() {
    this.sleepers.forEach((sleeper) => sleeper.wakeup());
    this.sleepers = [];
  }
}
