// Balance values. A world overrides any of them through worlds.config (JSON).
export const DEFAULTS = {
  baseXp: 100, growthFactor: 1.5, startingCash: 200,
  maxActiveMissions: 1,
  acceptCooldownSeconds: 10, travelCooldownSeconds: 5, workCooldownSeconds: 120,
  crimeCooldownSeconds: 60, crimeRewardCooldownSeconds: 120, investigateCooldownSeconds: 30, heistCooldownSeconds: 900,
  rateLimitMax: 8, rateLimitWindowSeconds: 10,
  mugChance: 0.55, stealChance: 0.6, witnessChance: 0.6,
  arrestSuspicion: 50, jailSecondsPerStar: 90, jailRepeatWindowDays: 7, jailRepeatPercent: 50, jailRepeatMaxSteps: 3, jailMaxSeconds: 1200, finePerStar: 50, bailPerStar: 150, arrestBounty: 100,
  policeCaseSeconds:300, policeBankCaseSeconds:900, policeRepeatCaseSeconds:900, policeRepeatWindowSeconds:1800, policeStationDistrict:"downtown",
  heatDecayPerMinute: 3, npcCrimeChance: 0.55, npcArrestChance: 0.35,
  heistBaseChance: 0.35, heistPerCrew: 0.12, heistMaxCrew: 4,
  crewCreateCost: 500,
  gigCooldownSeconds: 90, careerSkillXp: 12, districtGigLimit: 3, gigOfferSeconds: 3600,
  propertyVaultSlots:12, propertyRentCapHours: 6, propertyResalePercent: 75, propertyMarketSwingPercent:12, propertyDownPaymentPercent:30, propertyMortgageFeePercent:10,
  homeRaidCooldownSeconds:1800,businessRaidCooldownSeconds:900,homeRaidLossCap:150,homeRaidLossPercent:20,homeRaidMinLevel:2,sleepingBurglarySentencePercent:175,businessRaidCashCap:120, academyDistrict: 'downtown',
  homeAlarmCost:120,homePatrolCost:100,homePatrolSeconds:1800,
  homeAlarmWinPenaltyPercent:12,homePatrolWinPenaltyPercent:18,homeAlarmCatchBonusPercent:15,homePatrolCatchBonusPercent:27,
  trainingCooldownSeconds: 180, trainingCost: 25, trainingSkillXp: 15,
  hospitalSeconds: 100, hospitalKnockoutHealth: 20, trialHearingSeconds: 90, trialEvidenceThreshold: 65,
  npcFriendWarningChance: 0.3, npcTalkCooldownSeconds: 300, npcCycleSeconds: 60, npcRecentSeconds: 300, npcNewPlayerGraceSeconds: 180,
  npcVictimCooldownSeconds: 600, bagExposureSeconds: 1800, npcPlayerTargetChance: 0.35, npcLossCap: 20, npcLossPercent: 10,
  npcEconomyEnabled:true,npcKingpinCapital:4500,npcBossCapital:1800,npcPoliceCapital:350,npcWalletReserve:100,npcMaxProperties:3,npcSavingsCap:5000,
  substancesEnabled: true, effectSeconds: 900, comedownSeconds: 300, carryLimit: 10, stashLimit: 50,
  gymCooldownSeconds:180,gymCost:15,gymSkillXp:18,dealerTradeBonusPercent:15,dealerTerritoryDeals:3,crewFeudSeconds:1800,vehicleResalePercent:65,
  demandPerHour: 10, licenceCost: 300, growCycleSeconds: 600,
};
export type Config = typeof DEFAULTS;

// Total XP needed to leave `level`.
export const requiredXp = (level: number, c: Config) => Math.floor(c.baseXp * level ** c.growthFactor);
