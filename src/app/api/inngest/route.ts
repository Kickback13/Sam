import { serve } from "inngest/next";

import { inngest } from "@/features/h4a/jobs/client";
import { h4aFunctions } from "@/features/h4a/jobs/functions";
import { receptionistFunctions } from "@/features/receptionist/jobs/functions";

/** Inngest endpoint (signed by INNGEST_SIGNING_KEY in production). See ADR-023 and ADR-056. */
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [...h4aFunctions, ...receptionistFunctions],
});
