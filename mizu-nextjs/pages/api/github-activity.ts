import type { NextApiRequest, NextApiResponse } from "next";
import { githubActivityResponse } from "../../functions/api/github-activity";

// Local Next development only. Cloudflare serves the same path after export.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  const response = await githubActivityResponse();
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.status(response.status).send(await response.text());
}
