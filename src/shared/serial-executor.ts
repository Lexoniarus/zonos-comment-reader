export class SerialExecutor {
  private tail: Promise<void> = Promise.resolve();

  run<Result>(operation: () => Result | Promise<Result>): Promise<Result> {
    const result = this.tail.then(operation);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  whenIdle(): Promise<void> {
    return this.tail;
  }
}
