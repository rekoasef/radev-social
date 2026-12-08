// The checker against the first plan, untouched: it has to find its errors by itself.
import { readFileSync } from "node:fs";
import { checkPlan } from "./check";

await checkPlan(JSON.parse(readFileSync("out/ai-plan-v1.json", "utf8")).scenes, "v1");
