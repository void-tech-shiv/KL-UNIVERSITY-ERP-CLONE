// Partial public curriculum seed checked 2026-12-01. Curriculum titles are provisional
// where a curriculum is a draft. An authenticated ERP description always wins.
// Do not infer names from code prefixes or strip code suffixes.
const catalog: ReadonlyArray<readonly [string,string]> = [
  // https://y26bca.klef.in/
  ["26CA1101E","Java Programming"],
  ["26CA1205E","Python Programming"],
  ["26CA1204E","Data Structures"],
  ["26CA2317E","Generative AI Foundations"],
  ["26CA2319E","AI Platform Engineering"],
  ["26CA3123E","Agentic AI & Applications"],
  ["26CA1102E","Mathematics for Computer Applications"],
  ["26CA2112E","Applied Networks & Virtualization"],
  ["26CA2215E","Deep Learning Foundations"],
  ["26CA1103E","Linux Systems Programming"],
  ["26CA1309E","Operating Systems & Concurrent Programming"],
  ["26UC1108E","English Communication I"],
  // https://y26mca.klef.in/
  ["26CA5101E","Python Programming I — Foundations & OOP"],
  ["26CA5205E","Python Programming II — DSA & Problem Solving"],
  ["26CA5206E","Full Stack Development I — Flask, Django, PostgreSQL"],
  ["26CA5309E","Full Stack Development II — FastAPI, MongoDB, React"],
  ["26CA5207E","Artificial Intelligence & Machine Learning"],
  ["26CA5310E","Applied Deep Learning, LLM Engineering & RAG"],
  ["26CA6113E","GenAI API & AI Platform Engineering"],
  ["26CA6215E","Agentic AI with Full Stack & MCP"],
  ["26CA6114E","Data Science, Analytics & Visualization"],
  ["26CA6320E","Data Science for Scale — Distributed Computing"],
  ["26CA5102E","Linux & Operating System Administration"],
  ["26CA5103E","Database & Distributed Database Administration"],
  ["26CA5104E","Cloud Administration & Cloud DevOps"],
  ["26CA5311E","HPC Administration & Cluster Management"],
  ["26CA5312E","Adaptive Software Engineering with MLOps"],
  ["26CA5208E","Offensive Security — Pen Testing & Red Teaming"],
  ["26CA6217E","Defensive Security — SOC, SIEM & DFIR"],
  // https://y26bba.klef.in/
  ["26BB1101E","Microeconomics for Business Decisions"],
  ["26BB1311E","Macroeconomics & Global Markets"],
  ["26BB1206E","Financial Accounting & Corporate Reporting"],
  ["26BB1312E","Management & Cost Accounting for Decisions"],
  ["26BB3328E","Business Ethics, ESG, Law & Regulatory Compliance"],
  ["26BB1105E","Business Environment & Perspectives of Management"],
  ["26BB1102E","Calculus & Linear Algebra for Business"],
  ["26BB1207E","Statistics & Probability for Business"],
  ["26BB1104E","Business Communication: Speaking & Writing"],
  ["26BB2115E","Negotiation & Executive Communication"],
  ["26FL2202E","Japanese for Global Business"],
  ["26FL2203E","Korean for Global Business"],
  ["26FL2201E","German for Global Business"],
  ["26FL2204E","Spanish for Global Business"],
  ["26BB1103E","Python Programming for Business"],
  ["26BB1208E","Data Engineering: SQL, Warehousing & Pipelines"],
];
export function buildCourseNames(courses:ReadonlyArray<{code:string;name:string}> = []):Map<string,string>{
  const names = new Map<string,string>(catalog);
  for(const course of courses){
    if(typeof course.code!=='string'||typeof course.name!=='string')continue;
    const code=course.code.trim().toUpperCase(), name=course.name.trim();
    if(code&&name&&name.toUpperCase()!==code)names.set(code,name);
  }
  return names;
}
