// JwtService stand-in (HS256) built on hono/jwt, matching the calls AuthService makes.
import { sign, verify } from "hono/jwt";

type SignOptions = { secret: string; expiresIn?: number };

export class JwtService {
  async signAsync(payload: Record<string, unknown>, options: SignOptions) {
    const iat = Math.floor(Date.now() / 1000);
    const body: Record<string, unknown> = { ...payload, iat };
    if (options.expiresIn) body.exp = iat + Number(options.expiresIn);
    return sign(body, options.secret, "HS256");
  }
  async verifyAsync<T>(token: string, options: { secret: string }): Promise<T> {
    return (await verify(token, options.secret, "HS256")) as T;
  }
}
