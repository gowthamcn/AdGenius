export interface SampleMeetingTemplate {
  slug: string;
  label: string;
  isDemo: true;
  title: string;
  meetingDate: string;
  meetingType: string;
  participants: string[];
  description: string;
  transcript: string;
}

export const SAMPLE_MEETINGS: SampleMeetingTemplate[] = [
  {
    slug: 'college-project-planning',
    label: 'Demo: College Project Planning Meeting',
    isDemo: true,
    title: 'Capstone M1-P2 Architecture & Sprint Kickoff',
    meetingDate: '2026-12-14',
    meetingType: 'Academic Project',
    participants: ['Ananya Sharma', 'Rahul Verma', 'Priya Nair', 'Kabir Mehta'],
    description: 'Demo meeting covering system architecture, documentation responsibilities, UI prototype review, and unclear assignments.',
    transcript: `Ananya Sharma: Welcome everyone. Let's align on our M1-P2 MeetMind AI capstone deliverables for the semester review.
Rahul Verma: First, let's lock in the backend stack. After benchmarking SQLite with Node and Python prototypes, we agreed to standardize our persistence layer on relational SQLite tables with foreign keys for meetings, decisions, action items, and clarifications.
Ananya Sharma: Agreed. That decision is final—we will use SQLite as our single source of truth.
Kabir Mehta: I will design and implement the database schema and REST API endpoints by 2026-12-18. I'll also share the Postman test suite once the routes are live.
Rahul Verma: Sounds good. I'll take ownership of writing the technical architecture documentation and API reference.
Priya Nair: Rahul, do you have a target date for the documentation?
Rahul Verma: Not yet, let's keep the deadline open until the API endpoints stabilize.
Ananya Sharma: Okay, noted. Also, someone needs to prepare the final project presentation deck for our faculty demo on 2026-12-22.
Kabir Mehta: We should also make sure we finish the database migration tests soon.
Ananya Sharma: Wait—who is handling the frontend UI dashboard and calendar components?
Rahul Verma: Priya might update the frontend components and build the analytics charts if she finishes her exam prep on time.
Priya Nair: Maybe, I'll confirm after Wednesday. One more confirmed task: Ananya, since you're coordinating with Professor Rao, can you send him the midterm milestone report by tomorrow?
Ananya Sharma: Yes, I will email Professor Rao the milestone report by tomorrow afternoon.`,
  },
  {
    slug: 'software-dev-team',
    label: 'Demo: Software Development Team Meeting',
    isDemo: true,
    title: 'Q4 Platform Reliability & API Release Sync',
    meetingDate: '2026-12-15',
    meetingType: 'Engineering Standup',
    participants: ['Elena Vance', 'Marcus Chen', 'David Kim', 'Sofia Patel'],
    description: 'Demo engineering sync covering production incident follow-ups, rate limiting decisions, and unconfirmed deployment ownership.',
    transcript: `Elena Vance: Thanks for joining our release readiness sync. Let's review the checkout latency spike from yesterday.
Marcus Chen: Looking at the traces, our retry logic amplified upstream timeouts. We decided to introduce exponential backoff with a strict 3-retry cap and circuit breaker on all external API calls.
Elena Vance: Confirmed decision—we will enforce the 3-retry cap across all backend microservices.
David Kim: I will implement the rate limiter middleware and circuit breaker by 2026-12-19.
Sofia Patel: Great. I'll update our integration test suite to cover malformed JSON recovery and timeout fallbacks by Friday.
Marcus Chen: Someone should audit the production environment variables and rotate the staging webhook secret before the release window.
Elena Vance: Let's also make sure the load testing dashboard is refreshed soon so QA can sign off.
David Kim: Maybe Sofia can pair with DevOps on the canary rollout checklist next week?
Sofia Patel: Let me check my sprint capacity before committing to the canary checklist.
Elena Vance: Understood. Lastly, Marcus will publish the post-mortem summary to the engineering wiki, though we haven't picked a due date yet.`,
  },
  {
    slug: 'marketing-strategy',
    label: 'Demo: Marketing Strategy Meeting',
    isDemo: true,
    title: 'Q1 Product Launch & Demand Generation Review',
    meetingDate: '2026-12-12',
    meetingType: 'Strategy & Marketing',
    participants: ['Maya Lin', 'Jordan Brooks', 'Nadia Al-Mansoor', 'Liam OConnor'],
    description: 'Demo marketing planning session illustrating budget approvals, explicit campaign owners, and ambiguous creative deliverables.',
    transcript: `Maya Lin: Let's finalize our Q1 launch plan for the enterprise workflow release.
Jordan Brooks: Based on last quarter's conversion numbers, we decided to shift 60% of paid acquisition spend from broad social ads to technical webinar sponsorships and targeted LinkedIn campaigns.
Maya Lin: That's approved. We're officially reallocating 60% of the paid budget to webinars and LinkedIn.
Nadia Al-Mansoor: I will finalize the webinar landing page copy and email nurture sequence by 2026-12-21.
Liam OConnor: I'll produce the product walkthrough video and customer case study deck, just need to confirm the exact delivery date once video editing wraps.
Jordan Brooks: Someone needs to coordinate with the design agency to refresh the social media ad banners.
Maya Lin: Also, we need to launch the partner co-marketing newsletter soon.
Nadia Al-Mansoor: Liam might handle the press kit distribution if PR approves the messaging in time.
Maya Lin: Let's keep that tentative for now. Jordan, can you send the finalized Q1 budget breakdown to finance by next Monday?
Jordan Brooks: Yes, I'll submit the Q1 budget breakdown to finance by next Monday.`,
  },
];
