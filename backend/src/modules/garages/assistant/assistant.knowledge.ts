const aaa = "https://www.aaa.com/autorepair/articles/";
const denso = "https://assets.denso-am.eu/production/attachments/";

export const diagnosticReferences = [
  {
    topic: "Poor fuel economy",
    matches: /fuel economy|fuel consumption|gas mileage|fuel efficiency/i,
    publisher: "AAA",
    url: "https://mwg.aaa.com/automotive/auto-repair/articles/car-tune-up-warning-signs-checklist",
    check:
      "Confirm the change over comparable driving, check cold tire pressures against the door placard, and review fuel trim and applicable trouble codes before suspecting parts.",
  },
  {
    topic: "Overheating",
    matches: /overheat|coolant|temperature/i,
    publisher: "AAA",
    url: "https://ww1.aaa.com/autorepair/articles/car-overheating-8-causes-and-solutions",
    check:
      "Record the temperature and operating conditions. Only inspect coolant once the engine is cold. Review leaks, fan operation and cooling-system measurements against service information.",
  },
  {
    topic: "Engine misfire",
    matches: /misfire|rough idle|P030[0-9]/i,
    publisher: "DENSO",
    url: denso + "Spark-Plug-Manual-English_v2.pdf#page=67",
    check:
      "Record freeze-frame data when available. Compare ignition and plug findings with fueling and mechanical test results before concluding the cause.",
  },
  {
    topic: "Starting problems",
    matches: /start|starter|crank/i,
    publisher: "DENSO",
    url: denso + "Starter-Alternator-Manual-English.pdf#page=29",
    check:
      "Distinguish no-crank from crank/no-start. Record battery state, connections and starting-circuit test results when applicable.",
  },
  {
    topic: "Unusual noise",
    matches: /noise|knock|rattle|grind|squeal/i,
    publisher: "AAA",
    url: aaa + "13-common-car-problems-explained",
    check:
      "Record the location and whether noise is linked to engine speed, vehicle speed, steering or braking before isolating the source.",
  },
  {
    topic: "Battery issues",
    matches: /battery|charging|corrosi|voltage/i,
    publisher: "AAA",
    url: aaa + "14-reasons-why-your-car-wont-start",
    check:
      "Document terminal condition and battery state. Use electrical test readings and the vehicle specification to distinguish a battery fault from poor connections or charging problems.",
  },
  {
    topic: "Braking problems",
    matches: /brak|pedal|rotor/i,
    publisher: "AAA",
    url: "https://ww2.aaa.com/autorepair/articles/11-ways-to-know-you-may-need-new-brakes",
    check:
      "Record the pedal symptom, noise and pull. Inspect and measure components per service specifications. Escalate unsafe braking for qualified review before any road test.",
  },
] as const;

export function relevantReferences(context: string) {
  return diagnosticReferences
    .filter((reference) => reference.matches.test(context))
    .map(({ topic, publisher, url, check }) => ({ topic, publisher, url, check }));
}
