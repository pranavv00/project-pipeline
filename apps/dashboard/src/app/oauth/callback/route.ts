import { handleCallback } from "../../../oauth";
import { oauthDeps } from "../../../runtime";
export const dynamic = "force-dynamic";
// https://nextjs.org/docs/app/api-reference/file-conventions/route
/** The proxy relays the provider navigation as a same-origin form. Register this exact path as the OAuth redirect URI. */
export async function POST(request: Request) {
  return handleCallback(request, await oauthDeps());
}
