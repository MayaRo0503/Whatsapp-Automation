// /src/services/segment.service.js
// Builds a "segment description" and resolves recipients list.

const { getApprovedContacts } = require("./contacts.service");

async function buildSegment({ within24h, excludeCampaignId } = {}) {
  const recipients = await getApprovedContacts({ within24h });
  const desc = `YES only${within24h ? " (within 24h)" : ""}${
    excludeCampaignId ? `; exclude ${excludeCampaignId}` : ""
  }`;
  // For now we don't implement excludeCampaignId. Can be added by checking Broadcast_Recipients.
  return { recipients, segmentDesc: desc };
}

module.exports = { buildSegment };
