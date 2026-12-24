const nonnegative = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;

export function storageEnvelope({surplusMW, sourceLimitMW, surplusHours, capacityMWh, powerMW, roundTripEfficiency, peakHours}) {
  const availableMWh = nonnegative(surplusMW) * nonnegative(surplusHours);
  const usableMWh = Math.min(nonnegative(surplusMW), nonnegative(sourceLimitMW)) * nonnegative(surplusHours);
  const capacity = nonnegative(capacityMWh);
  const power = nonnegative(powerMW);
  const eta = Math.max(0, Math.min(1, nonnegative(roundTripEfficiency) / 100));
  const peak = nonnegative(peakHours);
  const chargeMWh = Math.min(usableMWh, capacity, power * nonnegative(surplusHours));
  const maximumDischargeMWh = chargeMWh * eta;
  const maximumDischargeMW = peak > 0 ? Math.min(power, maximumDischargeMWh / peak) : 0;
  return {availableMWh, chargeMWh, maximumDischargeMWh, maximumDischargeMW, efficiency:eta};
}

export function batteryThroughputCostPerKWh({capexPerKWh, lifetimeYears, cyclesPerYear, fixedOMPercent=2.5}) {
  const capex = nonnegative(capexPerKWh);
  const years = nonnegative(lifetimeYears);
  const cycles = nonnegative(cyclesPerYear);
  if (!years || !cycles) return null;
  return capex / (years * cycles) + capex * nonnegative(fixedOMPercent) / (100 * cycles);
}

export function computeWorkloadShift({surplusMW, sourceLimitMW, surplusHours, peakHours, itMW, flexibleShare, metroPUE, honamPUE,
  peakValuePerKWh, surplusOpportunityCost, shiftCostPerITkWh}) {
  const availableMWh = nonnegative(surplusMW) * nonnegative(surplusHours);
  const usableMWh = Math.min(nonnegative(surplusMW), nonnegative(sourceLimitMW)) * nonnegative(surplusHours);
  const pueMetro = Math.max(1, nonnegative(metroPUE));
  const pueHonam = Math.max(1, nonnegative(honamPUE));
  const sharedWindowHours = Math.min(nonnegative(surplusHours), nonnegative(peakHours));
  const itLimitMWh = nonnegative(itMW) * Math.min(1, nonnegative(flexibleShare) / 100) * sharedWindowHours;
  const itMWh = Math.min(itLimitMWh, usableMWh / pueHonam);
  const honamFacilityMWh = itMWh * pueHonam;
  const metroAvoidedMWh = itMWh * pueMetro;
  const netEnergyChangeMWh = metroAvoidedMWh - honamFacilityMWh;
  const grossValue = metroAvoidedMWh * 1000 * nonnegative(peakValuePerKWh);
  const surplusCost = honamFacilityMWh * 1000 * nonnegative(surplusOpportunityCost);
  const shiftingCost = itMWh * 1000 * nonnegative(shiftCostPerITkWh);
  return {
    availableMWh,
    itMWh,
    honamFacilityMWh,
    metroAvoidedMWh,
    netEnergyChangeMWh,
    unusedSurplusMWh:Math.max(0, availableMWh - honamFacilityMWh),
    grossValue,
    surplusCost,
    shiftingCost,
    netBenefit:grossValue - surplusCost - shiftingCost
  };
}

