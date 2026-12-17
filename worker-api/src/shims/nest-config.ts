// ConfigService stand-in backed by Worker env bindings.
export class ConfigService {
  constructor(private readonly values: Record<string, unknown> = {}) {}
  get<T = unknown>(key: string, fallback?: T): T {
    const v = this.values[key];
    return (v === undefined || v === null || v === "" ? fallback : v) as T;
  }
  getOrThrow<T = unknown>(key: string): T {
    const v = this.values[key];
    if (v === undefined || v === null || v === "") throw new Error(`Missing config ${key}`);
    return v as T;
  }
}
