import { prepareReturns } from "./prepare-returns.mjs";

// Exercise the Pages playback path in next dev without committing copies.
for (const house of ["cottage", "lodge"]) {
  await prepareReturns("public/axis/flight", house, { segmentsOnly: true });
}
