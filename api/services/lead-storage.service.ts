// api/services/lead-storage.service.ts

export type LeadStatus =
  | "discovered"
  | "validated"
  | "approved"
  | "failed";

export interface StoredLead {
  id?: string;
  website: string;
  email?: string | null;
  companyName?: string;
  country?: string;
  industry?: string;

  score?: number;

  status: LeadStatus;

  source?: string; // crawler / api / manual
  createdAt: Date;
  updatedAt: Date;
}

export class LeadStorageService {
  constructor(private db: any) {} 
  // replace `any` with your Postgres/Mongo client later

  /**
   * SAVE OR UPDATE DISCOVERED LEAD
   */
  async upsertLead(lead: StoredLead): Promise<void> {
    const existing = await this.findByWebsite(lead.website);

    if (existing) {
      await this.db.update("leads", lead.website, {
        ...lead,
        updatedAt: new Date(),
      });
    } else {
      await this.db.insert("leads", {
        ...lead,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
  }

  /**
   * GET LEADS BY STATUS (WORKER FEED)
   */
  async getLeadsByStatus(status: LeadStatus): Promise<StoredLead[]> {
    return this.db.findMany("leads", { status });
  }

  /**
   * UPDATE LEAD STAGE
   */
  async updateStatus(website: string, status: LeadStatus, extra?: Partial<StoredLead>) {
    return this.db.update("leads", website, {
      status,
      ...extra,
      updatedAt: new Date(),
    });
  }

  /**
   * PREVENT DUPLICATES
   */
  async findByWebsite(website: string): Promise<StoredLead | null> {
    return this.db.findOne("leads", { website });
  }
}