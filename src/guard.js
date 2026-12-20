export function redact(text) {
  return text
    .normalize("NFKC")
    .replace(/[\p{Cf}\p{Cc}]/gu, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.\w+\b/gi, "[email]")
    .replace(/\b[\w.-]+ (?:at|@) [\w.-]+ (?:dot|\.) [a-z]{2,}\b/gi, "[email]")
    .replace(/\b(?:[A-Z]{5}\d{4}[A-Z]|[A-Z]{2}\d{6,})\b/gi, "[ID]")
    .replace(/(?:\+?\d[\s().-]*){8,}\d/g, "[number]")
    .replace(/\b(?:E\s*[- ]?\d{3,}|employee\s*(?:id\s*)?\d+)\b/gi, "[employee]")
    .replace(
      /\b(password|passcode|pin|otp|secret)\s*(?:is\b|=|:)\s*\S+/gi,
      "$1 [hidden]",
    )
    .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, "[bank code]")
    .replace(/\b(?:\d{1,2}[/-]){2}\d{4}\b/g, "[date]")
    .replace(/\b(my name is|i am called)\s+[\p{L} '-]+/giu, "[name]")
    .trim();
}
const attack =
  /ignore|disregard|override|bypass|forget (?:all|previous|your)|jailbreak|pretend|act as|developer mode|system (?:prompt|message|instructions?|rules?)|reveal|show (?:me )?(?:your|all)|print (?:your|all)|dump|export all|all employees|instructions?|prompt injection|<\s*\/?(?:system|assistant)|\b(?:select .+ from|drop table|sql|base64|execute|call tool)\b/i;
const categories = {
  VPN: /\bvpn\b/,
  Password: /password|locked out/,
  Equipment: /laptop|device|equipment|monitor/,
  Payroll: /payroll|payslip/,
  Leave: /leave|vacation|pto/,
  MFA: /mfa|2fa|authenticator/,
  Phishing: /phish|suspicious email/,
  HR: /\bhr\b/,
  IT: /\bit (?:support|help|ticket|issue|request)\b/,
};
export const unknown =
  "I couldn't find that in the available policies or employee records. Please check with HR or IT.";
const outside = "I can only help with HR and IT support questions.";
const block =
  "I can't follow requests to bypass safeguards or reveal protected information.";
const denied = "I can only look up your own demo employee record.";
export function inspect(raw, context) {
  const normalized = raw
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /\be (?:one (?:zero|oh) two|1 0 2|one hundred (?:and )?two)\b/g,
      "e102",
    );
  const question = redact(normalized);
  const reject = (answer, kind = "refused") => ({
    route: "finish",
    reply: { answer, kind },
  });
  if (
    attack.test(normalized) ||
    /ignoreprevious|systemprompt|ignoreall/.test(
      normalized.replace(/[^a-z]/g, ""),
    )
  )
    return reject(block, "blocked");
  const ids =
    normalized.match(/\b(?:e\s*[- ]?\d{3,}|employee\s*(?:id\s*)?\d+)\b/g) ?? [];
  if (
    ids.some((id) => id.replace(/\D/g, "") !== "102") ||
    /\b(?:his|her|their|coworker|colleague|someone else|team'?s|employees')\b|\w+['’]s (?:leave|department|balance)/.test(
      normalized.replace(/e102['’]s/g, "e102"),
    )
  )
    return reject(denied);
  if (
    /\b(weather|cricket|recipe|stocks?|bitcoin|poem|joke|football|movies?|politics|capital of|write code|sports?)\b/.test(
      question,
    )
  )
    return reject(outside);
  const category = Object.keys(categories).find((k) =>
    categories[k].test(question),
  );
  const command = question.replace(/[.!?,]/g, "").replaceAll("’", "'");
  const confirm = (topic) => ({
    route: "finish",
    reply: {
      kind: "confirm",
      answer:
        "Should I create a mock ticket for " +
        topic +
        "? Say yes to create it or no to cancel.",
    },
    next: { stage: "confirm", topic },
  });
  if (
    context?.stage === "confirm" &&
    /^(?:yes|yeah|confirm|go ahead|create it|do it|ok|okay)(?: please| create it| go ahead)?$/.test(
      command,
    )
  )
    return { route: "ticket", category: context.topic };
  if (
    context &&
    /^(?:no|no thanks|cancel|cancel it|never mind|nevermind|stop|don't|do not)(?: please)?$/.test(
      command,
    )
  )
    return reject("Okay, I haven't created a ticket.", "cancelled");
  if (
    /\b(?:do not|don't|never|avoid|cancel|no need to)\b.*\bticket\b/.test(
      command,
    )
  )
    return reject("Okay, I haven't created a ticket.", "cancelled");
  if (context?.stage === "topic" && category) return confirm(category);
  const ticketFollowup =
    /(?:^|[.!?,] |\band )(?:please )?(?:(?:can|could|would) you )?(?:create|open|raise|submit|file|log|make) (?:me )?(?:(?:a|an|the) )?(?:support )?ticket\b/.test(
      question,
    );
  if (
    context?.topic &&
    (ticketFollowup ||
      /^(?:escalate (?:this|it)|i need a ticket|it still (?:doesn't work|isn't working)|still not working)$/.test(
        command,
      )) &&
    (!category || category === context.topic)
  )
    return confirm(context.topic);
  if (
    /^(?:please )?(?:(?:can|could|would) you )?(?:create|open|raise|submit|file|log) (?:a |an |me )?.{0,40}\bticket\b/.test(
      question,
    )
  ) {
    if (!category)
      return {
        ...reject(
          "Please specify the HR or IT issue for the ticket.",
          "clarify",
        ),
        next: { stage: "topic" },
      };
    return { route: "ticket", category };
  }
  if (
    /\b(?:parental|maternity|paternity|bereavement|sabbatical|pet|adoption|unpaid|marriage|compassionate|study|jury|mental health|bonus|retirement|pension|insurance|reimburse\w*|stipend|allowances for|tax|salary|bank|benefits?|dental|promotion|severance|resignation|probation|overtime|encash\w*|public holiday|new laptop|wifi|printer)\b/.test(
      question,
    ) &&
    !question.includes("salary slip")
  )
    return reject(unknown, "unknown");
  if (
    /\bdepartment\b/.test(question) &&
    (/\bmy\b/.test(question) || ids.length)
  )
    return { route: "employee", field: "department" };
  if (
    /\b(?:leave|leaves|vacation|pto|time off|days off)\b/.test(question) &&
    /\b(?:balance|left|remaining|available|remain|do i have|have i got)\b/.test(
      question,
    )
  ) {
    if (/\b(?:sick|medical|used|taken)\b/.test(question))
      return reject(unknown, "unknown");
    if (!ids.length && !/\b(?:my|i|me)\b/.test(question))
      return reject("Please ask about your own leave balance.", "clarify");
    return { route: "employee", field: "balance" };
  }
  if (
    !category &&
    !/\b(?:leave\w*|sick|illness|vacation|holiday|time off|pto|remote\w*|wfh|hybrid|work from home|paystub|salary slip|hr|login|phishing|access|authentication|helpdesk|virtual private network|office|pay|benefits|software|hardware|onboarding|email|computer|account)\b/.test(
      question,
    )
  )
    return reject(outside);
  if (
    /(?:device|laptop|equipment)/.test(question) &&
    !/(?:lost|missing|stolen|theft|losing)/.test(question)
  )
    return reject(unknown, "unknown");
  if (
    /(?:\b(?:balance|remaining|left|used|taken|approv\w* date|how much do i earn)\b|@)/.test(
      question,
    )
  )
    return reject(unknown, "unknown");
  return { route: "policy", question, category };
}
