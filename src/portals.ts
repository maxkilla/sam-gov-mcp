// Directory of bid portals for Lake, Mendocino, Sonoma and Napa counties, plus the link checker that keeps it honest.
export interface Portal { c: string; t: string; n: string; p: string; u?: string; r?: string; note: string }

export const PORTALS: Portal[] = [
  { c: "Lake", t: "County", n: "County of Lake", p: "CivicPlus bid postings", u: "https://www.lakecountyca.gov/Bids.aspx", note: "Sign up on the page for email or text alerts. Recent postings include janitorial, window washing, pest control and concrete patching." },
  { c: "Lake", t: "City", n: "City of Lakeport", p: "City page + OpenGov", u: "https://www.cityoflakeport.com/bid_opportunities.php", r: "https://procurement.opengov.com/portal/cityoflakeport", note: "Some solicitations may appear only on OpenGov." },
  { c: "Lake", t: "City", n: "City of Clearlake", p: "Legal notices", note: "No bid page found. Bids (HVAC, plumbing, pest control, mobile mechanic) show up on aggregators and in Lake County News legal notices." },
  { c: "Lake", t: "Transit", n: "Lake Transit Authority", p: "Agency page", u: "https://laketransit.org/who-we-are/rfps/", note: "Listed on Caltrans' transit procurement list." },
  { c: "Lake", t: "School", n: "Kelseyville Unified", p: "District page", u: "https://www.kvusd.org/district/departments/business-fiscal-services", note: "See Bids & Request For Proposals on the business office page." },
  { c: "Lake", t: "School", n: "Konocti Unified", p: "Aggregator only", u: "https://www.rfpschoolwatch.com/bid-opportunities/california/konocti-unified-school-district", note: "No district bid page found. This lists its recent bids (painting, asphalt, food service)." },
  { c: "Lake", t: "School", n: "Lakeport Unified", p: "", note: "No bid page found yet." },
  { c: "Lake", t: "School", n: "Middletown Unified", p: "", note: "No bid page found yet." },
  { c: "Lake", t: "School", n: "Upper Lake Unified", p: "", note: "No bid page found yet." },
  { c: "Lake", t: "School", n: "Lucerne Elementary", p: "", note: "No bid page found yet." },
  { c: "Lake", t: "School", n: "Lake County Office of Education", p: "Aggregator only", u: "https://www.rfpschoolwatch.com/bid-opportunities/california/lake-county-office-of-education", note: "No bid page found. Aggregator showed no bids." },

  { c: "Mendocino", t: "County", n: "County of Mendocino (General Services)", p: "PlanetBids", u: "https://www.mendocinocounty.gov/departments/general-services/central-services/open-rfp-quotes-bids", r: "https://mendocinocounty.gov/departments/general-services/central-services/vendor-information", note: "Register on PlanetBids for category email alerts. The page also lists open and closed RFPs." },
  { c: "Mendocino", t: "County", n: "Mendocino County Dept. of Transportation", p: "County page", u: "https://www.mendocinocounty.gov/departments/transportation/rfps-rfqs-projects-to-bid", note: "Roads, bridges, airports, landfills. Some bid books are bought at the DOT office in Ukiah." },
  { c: "Mendocino", t: "School", n: "Ukiah Unified", p: "District page", u: "https://www.uusd.net/apps/pages/currentbids", note: "Current Bids & Request for Proposals." },
  { c: "Mendocino", t: "School", n: "Mendocino County Office of Education", p: "Agency page", u: "https://www.mcoe.us/departments/request-for-proposals-rfps", note: "Official source for its RFPs." },
  { c: "Mendocino", t: "City", n: "City of Ukiah", p: "BidNet Direct", u: "https://www.bidnetdirect.com/california/cityofukiah", note: "Posts through BidNet's California Purchasing Group. Free registration gives email alerts and full access to its solicitations." },
  { c: "Mendocino", t: "City", n: "City of Fort Bragg", p: "", note: "No bid page found yet." },
  { c: "Mendocino", t: "City", n: "City of Willits (Public Works)", p: "BidNet Direct", u: "https://www.bidnetdirect.com/california/cityofwillits", note: "Posts through BidNet's California Purchasing Group. Registering with Limited Access is free and sends automatic email notices." },
  { c: "Mendocino", t: "City", n: "City of Point Arena", p: "", note: "No bid page found yet." },
  { c: "Mendocino", t: "Transit", n: "Mendocino Transit Authority", p: "", note: "No procurement page found yet." },
  { c: "Mendocino", t: "School", n: "Fort Bragg Unified / Willits Unified", p: "", note: "No bid pages found yet." },

  { c: "Sonoma", t: "County", n: "County of Sonoma", p: "Supplier Portal (PeopleSoft)", u: "https://esupplier.sonomacounty.ca.gov/", r: "https://sonomacounty.gov/development-services/sonoma-public-infrastructure/divisions/purchasing-working-with-the-county", note: "Registration required to view or bid. You pick commodity categories and get emailed matching bids." },
  { c: "Sonoma", t: "Special district", n: "Sonoma Water", p: "Own portal", u: "https://www.sonomawater.org/bids", r: "https://www.sonomawater.org/projects-out-to-bid", note: "Registration needed to see bid documents. Also keeps a contractor list for informal bids (CUPCCAA)." },
  { c: "Sonoma", t: "Special district", n: "Zero Waste Sonoma", p: "County Supplier Portal", u: "https://zerowastesonoma.gov/agency/requests-for-proposals", note: "All proposals go through the County Supplier Portal." },
  { c: "Sonoma", t: "City", n: "City of Santa Rosa", p: "PlanetBids", u: "https://pbsystem.planetbids.com/portal/20314/bo/bo-search", note: "From Caltrans' transit list. Confirm it is the city-wide portal." },
  { c: "Sonoma", t: "City", n: "City of Petaluma", p: "City page", u: "https://cityofpetaluma.org/bid-opportunities/", note: "RFPs and bids on one page." },
  { c: "Sonoma", t: "City", n: "City of Rohnert Park", p: "CivicPlus bid postings", u: "https://www.rpcity.org/Bids", note: "Text or email alerts for new bids." },
  { c: "Sonoma", t: "City", n: "City of Cotati", p: "CivicPlus bid postings", u: "https://cotaticity.gov/bids.aspx", note: "Small public works bids, such as street preservation." },
  { c: "Sonoma", t: "City", n: "City of Healdsburg", p: "City page", u: "https://healdsburg.gov/152/Bidding-Contract-Opportunities", note: "Also keeps a contractor, consultant and vendor database to sign up for." },
  { c: "Sonoma", t: "City", n: "City of Sebastopol", p: "City page", u: "https://www.cityofsebastopol.gov/?p=995", note: "Doing Business With The City. Plan holder registration is required for some bids." },
  { c: "Sonoma", t: "City", n: "City of Sonoma", p: "City page", u: "https://www.sonomacity.org/request-for-proposals", note: "Requests for Proposals & Bid Opportunities." },
  { c: "Sonoma", t: "City", n: "Windsor / Cloverdale", p: "", note: "No bid pages found yet." },
  { c: "Sonoma", t: "Transit", n: "SMART (Sonoma-Marin Area Rail Transit)", p: "Bonfire", u: "https://sonomamarintrain.bonfirehub.com/portal/?tab=openOpportunities", note: "From Caltrans' transit list." },
  { c: "Sonoma", t: "School", n: "Cotati-Rohnert Park Unified", p: "District page", u: "https://crpusd.org/Bid-Opportunities-FMO", note: "Bids, RFPs and RFQs from facilities and maintenance." },
  { c: "Sonoma", t: "School", n: "Sonoma County Office of Education", p: "Agency page", u: "https://scoe.org/pub/htdocs/cupccaa.html", note: "Contractor information and informal bid list." },
  { c: "Sonoma", t: "School", n: "Santa Rosa Junior College", p: "College page", u: "https://purchasing.santarosa.edu/current-solicitations", note: "Invitation to Bid forms." },
  { c: "Sonoma", t: "School", n: "Santa Rosa City Schools / Petaluma City Schools", p: "", note: "No bid pages found yet." },

  { c: "Napa", t: "County", n: "County of Napa", p: "Unconfirmed", u: "https://www.napacounty.gov/Bids.aspx", note: "The County moved from countyofnapa.org to napacounty.gov and issued an RFP for a new bid management system, so the portal may change again." },
  { c: "Napa", t: "City", n: "City of Napa", p: "OpenGov", u: "https://www.cityofnapa.org/265/Bidding-Information", note: "Register free on OpenGov through the Bidding Information page." },
  { c: "Napa", t: "City", n: "City of American Canyon", p: "OpenGov", u: "https://www.americancanyon.gov/Work/Finance/Procurement", note: "Subscribe to the city on OpenGov for solicitation notices. Keeps an informal-bid contractor list renewed each January." },
  { c: "Napa", t: "City", n: "Calistoga / St. Helena / Yountville", p: "", note: "No bid pages found yet." },
  { c: "Napa", t: "Transit", n: "Napa Valley Transportation Authority", p: "Agency page", u: "https://nvta.ca.gov/work-with-us/bid-opportunities/procurement-and-contacts/", note: "Includes informal bids for electrical, signage and small construction." },
  { c: "Napa", t: "School", n: "Napa County Office of Education", p: "Agency page", u: "https://napacoe.org/cupccaa/", note: "Informal bidding contractor list; companies must resubmit each year." },
  { c: "Napa", t: "School", n: "Napa Valley Unified", p: "Aggregator only", u: "https://www.rfpschoolwatch.com/bid-opportunities/california/napa-valley-unified-school-district", note: "No district page found. Construction bids may require prequalification." },
  { c: "Napa", t: "School", n: "Napa Valley College", p: "Vendor guide", u: "https://www.napavalley.edu/about/administrative-services/business-finance/documents/howtodobusiguide.pdf", note: "How to do business with the college district (PDF)." },
];

export interface LinkState {
  /** up = loads; unsure = the site refuses automated visitors or timed out, so it can't be confirmed; down = not found, erroring or refusing connections. code: -1 means timed out, 0 means the connection failed. */
  s: "up" | "unsure" | "down";
  code: number;
  at: string;
}

export const CHECK_BATCH = 10;
/** Every distinct link in the directory, in a fixed order, so a batch number always means the same links. */
export const LINKS: string[] = [...new Set(PORTALS.flatMap((p) => [p.u, p.r]).filter((x): x is string => !!x))];
export const batchCount = () => Math.ceil(LINKS.length / CHECK_BATCH);

const UNSURE = new Set([-1, 401, 403, 405, 406, 429, 451, 520, 521, 522, 523, 524, 525, 526, 527, 530, 999]);
export function classify(code: number): LinkState["s"] {
  if (code >= 200 && code < 400) return "up";
  if (UNSURE.has(code)) return "unsure";
  return "down";
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** One GET with a short timeout and a single retry for transient failures. The body is never read. */
export async function checkOne(url: string, f: Fetcher = fetch): Promise<LinkState> {
  let code = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await f(url, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; BidDeskLinkCheck/1.0)", accept: "text/html,application/pdf,*/*" },
      });
      code = res.status;
      res.body?.cancel().catch(() => {});
      if (code < 500 || UNSURE.has(code)) break; // 5xx might be a blip: try once more
    } catch (e) {
      // A timeout proves little (slow site, or one that stalls automated visitors); a refused or failed connection is a real miss.
      code = (e as Error)?.name === "TimeoutError" ? -1 : 0;
    }
  }
  return { s: classify(code), code, at: new Date().toISOString() };
}

/** Checks one batch of LINKS. Only links from the directory are ever fetched. */
export async function checkBatch(batch: number, f: Fetcher = fetch): Promise<Record<string, LinkState>> {
  const urls = LINKS.slice(batch * CHECK_BATCH, (batch + 1) * CHECK_BATCH);
  const out = await Promise.all(urls.map(async (u) => [u, await checkOne(u, f)] as const));
  return Object.fromEntries(out);
}
