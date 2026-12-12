export interface Project {
  title: string;
  company: string;
  role: string;
  period: string;
  logo: string;
  endYear: number | null;
  tech: string[];
  description: string;
  highlights: string[];
}

export function relativeTime(endYear: number | null): string {
  if (!endYear) return 'Currently active';
  const now = new Date();
  const end = new Date(endYear, 11, 31);
  const diffMs = now.getTime() - end.getTime();
  const diffYears = diffMs / (1000 * 60 * 60 * 24 * 365.25);
  if (diffYears < 1) {
    const months = Math.max(1, Math.floor(diffYears * 12));
    return months === 1 ? '1 month ago' : `${months} months ago`;
  }
  const years = Math.floor(diffYears);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

// Highlight rules used in this file:
//  1. The description is the card's one-line headline (what + the biggest outcome).
//  2. Highlights never repeat the description; they add the "how" and supporting results.
//  3. Each bullet opens with a strong verb or the result, ends with impact where we have it.
//  4. Each fact lives in ONE project (no duplicated security / address-standardization bullets).
//  5. 2–3 bullets for early-career projects, 4–6 for recent ones.
//  Lines marked CHECK need Ravi to confirm the number before publishing.

export const projects: Project[] = [
  {
    title: "Banking & Sales Platform (RBC)",
    company: "Capgemini Technology Services",
    role: "Software Engineer",
    period: "2017 – 2018",
    logo: "/images/logos/capgemini.png",
    endYear: 2018,
    tech: ["C#", "VB.Net", ".NET", "MVC", "TFS"],
    description: "Web-based sales platform used by a major Canadian bank to sell financial products to customers, with configurable multi-environment deployment.",
    highlights: [
      "Built the Application Launch Pad module, which manages and refocuses application windows across the platform.",
      "Replaced per-environment settings with environment-detection config files, so the same build deployed cleanly to dev, staging, and production.",
      "Developed and maintained features across the C#/VB.NET MVC codebase as part of the Capgemini delivery team.",
    ],
  },
  {
    title: "Tech Modernization – Microservices Re-engineering",
    company: "Deloitte",
    role: "Business Technology Analyst",
    period: "2018 – 2019",
    logo: "/images/logos/deloitte.png",
    endYear: 2019,
    tech: ["C#", ".NET Core", "MongoDB", "Docker", "TFS"],
    description: "Broke a legacy monolith into near real-time microservices, cutting bulk processing for 1M records from 60+ hours to 2 minutes.",
    highlights: [
      "Split data cleaning, address standardization, identity resolution, and data governance out of the monolith into independent .NET Core services.",
      "Cut data loading for 100K records from 30 minutes to 1.3 minutes.",
      "Containerized every service with Docker so the same image ran identically in every environment.",
    ],
  },
  {
    title: "HP CX Transformation",
    company: "Deloitte",
    role: "Business Technology Analyst",
    period: "2019",
    logo: "/images/logos/deloitte.png",
    endYear: 2019,
    tech: ["C#", "MS SQL", ".NET Core", "SSIS"],
    description: "Built the SSIS ETL layer that loads multiple customer-experience data feeds into SQL Server for HP's CX transformation program.",
    highlights: [
      "Cleaned and routed each feed before load using lookup, derived-column, and conditional-split transformations.",
      "Wrote custom C# script components for transformations SSIS could not handle out of the box.",
    ],
  },
  {
    title: "CDP Implementation (LGE)",
    company: "Deloitte",
    role: "Business Technology Analyst",
    period: "2019 – 2020",
    logo: "/images/logos/deloitte.png",
    endYear: 2020,
    tech: ["GCP", "PostgreSQL", "Talend", "Apache Airflow", "Python", "Docker", "Linux"],
    description: "Built a configurable pipeline handling 400GB+ of partner files a day, cutting end-to-end processing from 18–20 days to 2–3 days.",
    highlights: [
      "Automated the full file lifecycle in one configurable pipeline: download, decrypt, unzip, cleanse, and load to cloud storage.",
      "Proposed and shipped a fix that cut a critical data feed's runtime from 13+ hours to under 1 hour.",
      "Orchestrated business-rule-driven data curation jobs in Apache Airflow.",
      "Built multi-format ingestion from cloud storage into relational and analytical databases.",
    ],
  },
  {
    title: "EDI & ERP Data Integration Platform",
    company: "Strategic Technology Resources International",
    role: "Full Stack Developer",
    period: "2020",
    logo: "/images/logos/stri.png",
    endYear: 2020,
    tech: [".NET Core", "Java", "MSSQL", "SSIS", "Azure"],
    description: "Integration layer that moves XML and CSV data through client ERP systems to identify customers and generate the right output files.",
    highlights: [
      "Built configurable console apps, Windows applications, and web services that load XML files into Azure-hosted database tables.",
      "Wrote the SQL stored procedures and views that transform the CSV and XML sources.",
      "Migrated existing web and Java applications to Azure and added LDAP-based sign-in.",
    ],
  },
  {
    title: "Full Stack Web Application Development",
    company: "Strategic Technology Resources International",
    role: "Full Stack Developer",
    period: "2020 – 2021",
    logo: "/images/logos/stri.png",
    endYear: 2021,
    tech: ["Angular", "AngularJS", "Node.js", "Asana", "Bitbucket"],
    description: "Client-facing single-page web applications built on AngularJS and Node.js.",
    highlights: [
      "Organized the front end into modular, reusable components to keep the codebase easy to maintain.",
      "Built and integrated RESTful APIs together with the back-end team.",
      "Served as the day-to-day contact between the dev team and the client, keeping scope and delivery dates clear.",
    ],
  },
  {
    title: "CDM Microservices – Identity & Data Quality",
    company: "Deloitte",
    role: "Product Engineer 2",
    period: "2021 – 2023",
    logo: "/images/logos/deloitte.png",
    endYear: 2023,
    tech: ["C#", "Python", "MongoDB", "Docker", "Kubernetes", "Azure", "GCP", "ArgoCD", "Grafana"],
    description: "Productized the near real-time microservices behind data cleaning, address standardization, and PII-based identity unification, running on Azure and GCP.",
    highlights: [
      "Built and productized five services (Cleanse, Convert, CASS address standardization, Pinning, and Stitch), each shipped as both a console app and a REST API.",
      "Fixed a production-blocking bottleneck in the digital-identity unification service with multi-threading, making it 4× faster.",
      "Fixed threading bugs in the PII-based unification service, making it 8× faster.",
      "Refactored the identity services to product standards, with each release adding a 10–12% speed-up.",
      "Cleared every WhiteSource and JFrog Xray finding and enabled TLS between services.",
      "Added runtime statistics to each service, which became the data source for the platform UI's metrics.",
    ],
  },
  {
    title: "Apache Airflow – Batch Ingestion Pipeline",
    company: "Deloitte",
    role: "Product Engineer 2",
    period: "2023 – 2024",
    logo: "/images/logos/deloitte.png",
    endYear: 2024,
    tech: ["Apache Airflow", "Python", "GCP", "Azure Kubernetes Service", "ArgoCD", "Grafana"],
    // CHECK: "improving scalability by 20%" — 20% more throughput? records/hour? Replace with the real measure.
    description: "Built the Airflow batch pipeline that chains the data quality and identity microservices end to end, cutting operational costs by 25%.",
    highlights: [
      "Designed and led an end-to-end functional test suite for the orchestration layer, so every pipeline change is validated before release.",
      "Found and fixed the integration gaps that blocked the data-splitting microservice, then wired it into the pipeline.",
      "Deployed the orchestration layer to AKS through ArgoCD and fixed the multithreading issues that only showed up after deployment.",
      "Built Grafana dashboards that bring pod metrics and logs from every environment into one view.",
    ],
  },
  {
    title: "Identity Resolution – Cloud Agnostic Platform",
    company: "Deloitte",
    role: "Product Engineer 2",
    period: "2023 – 2024",
    logo: "/images/logos/deloitte.png",
    endYear: 2024,
    tech: ["Apache Spark", "Apache Airflow", "Python", "GCP", "AWS", "Azure", "Databricks", "MongoDB", "PostgreSQL", "Docker", "Kubernetes"],
    description: "Rebuilt a legacy .NET identity resolution pipeline on Apache Spark to process 800M records, then took it multi-cloud (GCP, AWS, Azure Databricks) in 3 months.",
    highlights: [
      // CHECK: old text said both "70% performance improvement" and "reducing processing time by 50%". Keep one number.
      "Moved the matching logic from .NET to Spark, making the pipeline 70% faster at 800M-record scale.",
      "Cut client deployment time from weeks to hours with a self-service portal and one-click releases across all three clouds.",
      "Fixed pod resource starvation on GKE Autopilot by making the orchestration layer request pod resources dynamically.",
      "Built an analytics dashboard inside Databricks, removing the need for a separate UI service.",
      "Shipped hardened non-root container images that delivery teams can build and run on their own.",
      "Supported production deployments for retail, healthcare, and financial-services clients, resolving database crashes, connectivity failures, and processing blockers.",
    ],
  },
  {
    title: "Customer Segmentation – 3P Data & MRD Pipeline",
    company: "Deloitte",
    role: "Software Engineer III",
    period: "2025 – 2026",
    logo: "/images/logos/deloitte.png",
    endYear: 2026,
    tech: ["PySpark", "Databricks", "Feature Foundry", "Jupyter Notebooks", "GCP"],
    // CHECK: confirm MRD = model-ready dataset.
    description: "Automated third-party data preparation for customer segmentation, producing the model-ready dataset (MRD) the segmentation analysis runs on.",
    highlights: [
      "Built the PySpark data-prep pipeline on Databricks with data-quality checks built into each step.",
      // CHECK: add the before/after, e.g. "from ~X days of manual prep to a scheduled run".
      "Automated the third-party data pipeline end to end and delivered it to UAT, replacing a manual process.",
      "Gave analysts self-serve Jupyter notebooks to turn raw data into MRD-ready data without engineering help.",
      "Automated notebook deployment so releases need no manual steps.",
      "Raised test coverage to 90% and added static-analysis feedback across the segmentation and clustering modules.",
    ],
  },
  {
    title: "Customer Growth Opportunity Platform – AI/ML & Cloud-Native Architecture",
    company: "Deloitte",
    role: "Software Engineer III",
    period: "Jan 2026 – Aug 2026",
    logo: "/images/logos/deloitte.png",
    endYear: 2026,
    tech: ["GCP", "GKE", "KEDA", "Kubernetes", "Python", "PySpark", "BigQuery", "Cloud Run", "Helm"],
    description: "Moved an AI/ML customer-growth platform onto GKE and introduced HTTP-triggered KEDA autoscaling, which became the reference pattern for the wider product portfolio.",
    highlights: [
      "Owned the high-level design for containerizing the platform on GKE, from baseline assessment through production rollout.",
      // CHECK: if you have a cost or idle-compute number for scale-to-zero, add it here.
      "Replaced PostgreSQL polling with HTTP-triggered KEDA autoscaling for the clustering aggregator, so jobs start on demand and scale to zero between runs.",
      "Worked with DevOps to package the deployment as a reusable template, which sibling products now adopt instead of re-architecting.",
      "Cleared Mend scan findings across the codebase alongside the migration.",
    ],
  },
  {
    title: "Retail Pricing Platform – Zone & Store Pricing",
    company: "Deloitte",
    role: "Software Engineer III",
    period: "Sept 2026 – Present",
    logo: "/images/logos/deloitte.png",
    endYear: null,
    tech: ["Python", "FastAPI", "PostgreSQL", "Kubernetes", "GCP", "KEDA", "ArgoCD"],
    description: "Leading a 10-member engineering team delivering zone- and store-level retail pricing applications, from core pricing architecture through release and production stabilization.",
    highlights: [
      "Designed the core pricing capabilities: precomputed effective prices, recommendation workflows, competitor bundles, and nested price-change migrations.",
      "Lead end-to-end delivery of base price, recommendations, constraints, batching, RBAC, and pricing-data ingestion.",
      "Cleared 22 release-critical defects before release through small, validated PR cycles.",
      "Modernized CI/CD and container builds, and drove remediation of Snyk, OSS, DAST, and SonarQube findings.",
    ],
  },
];
