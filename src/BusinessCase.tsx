
import { useMemo, useState } from 'react'

type Proposal = {
  id: number
  name: string
  reduction: number
  implementationCost: number
  annualCost: number
  pros: string
  cons: string
}

const money = (value: number) =>
  value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  })

const number = (value: number) => Math.round(value).toLocaleString()

const numeric = (value: string) =>
  Math.max(0, Number(value) || 0)

const INITIAL_PROPOSALS: Proposal[] = [
  {
    id: 1,
    name: 'Department-routing validation',
    reduction: 50,
    implementationCost: 0,
    annualCost: 0,
    pros: 'Could prevent shipments from entering the wrong department before reaching AFE.',
    cons: 'Requires changes to routing logic and testing across departments.',
  },
]

export function BusinessCase() {
  const [leaksPerDay, setLeaksPerDay] = useState(0)
  const [operatingDays, setOperatingDays] = useState(250)
  const [upgradeExposure, setUpgradeExposure] = useState(95)
  const [upgradeCost, setUpgradeCost] = useState(8)
  const [recoveryMinutes, setRecoveryMinutes] = useState(5)
  const [hourlyRate, setHourlyRate] = useState(22)

  const [proposals, setProposals] = useState(INITIAL_PROPOSALS)
  const [nextId, setNextId] = useState(2)

  const baseline = useMemo(() => {
    const annualLeaks = leaksPerDay * operatingDays
    const laborPerLeak = (recoveryMinutes / 60) * hourlyRate
    const upgradePerLeak = upgradeCost * (upgradeExposure / 100)
    const costPerLeak = laborPerLeak + upgradePerLeak

    return {
      annualLeaks,
      laborPerLeak,
      upgradePerLeak,
      costPerLeak,
      annualLabor: annualLeaks * laborPerLeak,
      annualUpgrade: annualLeaks * upgradePerLeak,
      annualImpact: annualLeaks * costPerLeak,
    }
  }, [
    leaksPerDay,
    operatingDays,
    upgradeExposure,
    upgradeCost,
    recoveryMinutes,
    hourlyRate,
  ])

  const results = useMemo(
    () =>
      proposals.map((proposal) => {
        const prevented =
          baseline.annualLeaks * (proposal.reduction / 100)

        const grossSavings = prevented * baseline.costPerLeak
        const annualNet = grossSavings - proposal.annualCost

        const firstYearNet =
          annualNet - proposal.implementationCost

        const roi =
          proposal.implementationCost > 0
            ? (firstYearNet / proposal.implementationCost) * 100
            : null

        const payback =
          proposal.implementationCost === 0
            ? 0
            : annualNet > 0
              ? (proposal.implementationCost / annualNet) * 12
              : null

        return {
          ...proposal,
          prevented,
          grossSavings,
          annualNet,
          firstYearNet,
          roi,
          payback,
        }
      }),
    [proposals, baseline],
  )

  const updateProposal = (
    id: number,
    patch: Partial<Proposal>,
  ) => {
    setProposals((current) =>
      current.map((proposal) =>
        proposal.id === id
          ? { ...proposal, ...patch }
          : proposal,
      ),
    )
  }

  const addProposal = () => {
    setProposals((current) => [
      ...current,
      {
        id: nextId,
        name: 'New proposed solution',
        reduction: 0,
        implementationCost: 0,
        annualCost: 0,
        pros: '',
        cons: '',
      },
    ])
    setNextId((current) => current + 1)
  }

  const removeProposal = (id: number) => {
    setProposals((current) =>
      current.filter((proposal) => proposal.id !== id),
    )
  }

  const best = [...results].sort(
    (a, b) => b.firstYearNet - a.firstYearNet,
  )[0]

  return (
    <section className="sim business-case">
      <h1>Business case analysis</h1>
      <p>
        Estimate the financial impact of packing leaks, develop
        proposed fixes, and compare their projected costs and returns.
      </p>

      <div className="status">
        <strong>Research assumptions</strong>
        <p>
          Enter actual workplace findings where available. Estimates
          and projections are not confirmed company losses or guaranteed
          savings.
        </p>
      </div>

      <h2>1. Current operating impact</h2>
      <p>
        Enter the estimated number of cross-department shipments
        rejected at SLAM during a typical operating day.
      </p>

      <div className="cards">
        <div className="card">
          <small>Estimated annual leaks</small>
          <strong>{number(baseline.annualLeaks)}</strong>
        </div>
        <div className="card">
          <small>Estimated annual labor cost</small>
          <strong>{money(baseline.annualLabor)}</strong>
        </div>
        <div className="card">
          <small>Shipping-upgrade exposure</small>
          <strong>{money(baseline.annualUpgrade)}</strong>
        </div>
        <div className="card">
          <small>Total estimated annual impact</small>
          <strong>{money(baseline.annualImpact)}</strong>
        </div>
      </div>

      <div className="business-inputs">
        <label>
          Cross-department leaks per operating day
          <input
            type="number"
            min="0"
            value={leaksPerDay}
            onChange={(event) =>
              setLeaksPerDay(numeric(event.target.value))
            }
          />
        </label>

        <label>
          Operating days per year
          <input
            type="number"
            min="0"
            max="366"
            value={operatingDays}
            onChange={(event) =>
              setOperatingDays(
                Math.min(366, numeric(event.target.value)),
              )
            }
          />
        </label>

        <label>
          Average recovery time per shipment (minutes)
          <input
            type="number"
            min="0"
            step="0.5"
            value={recoveryMinutes}
            onChange={(event) =>
              setRecoveryMinutes(numeric(event.target.value))
            }
          />
        </label>

        <label>
          Employee hourly rate ($)
          <input
            type="number"
            min="0"
            step="0.5"
            value={hourlyRate}
            onChange={(event) =>
              setHourlyRate(numeric(event.target.value))
            }
          />
        </label>

        <label>
          Average shipping-upgrade cost ($)
          <input
            type="number"
            min="0"
            step="0.5"
            value={upgradeCost}
            onChange={(event) =>
              setUpgradeCost(numeric(event.target.value))
            }
          />
        </label>

        <label>
          Estimated upgrade exposure (%)
          <input
            type="number"
            min="0"
            max="100"
            value={upgradeExposure}
            onChange={(event) =>
              setUpgradeExposure(
                Math.min(100, numeric(event.target.value)),
              )
            }
          />
        </label>
      </div>

      <div className="status">
        <strong>Cost per rejected shipment:</strong>{' '}
        {money(baseline.costPerLeak)}
        <p>
          Labor: {money(baseline.laborPerLeak)} · Shipping exposure:{' '}
          {money(baseline.upgradePerLeak)}
        </p>
      </div>

      <h2>2. Proposed solutions</h2>
      <p>
        Create different improvement proposals. Estimate how much each
        solution could reduce leaks and enter its implementation and
        ongoing costs.
      </p>

      {proposals.map((proposal, index) => {
        const result = results[index]

        return (
          <div className="card proposal-card" key={proposal.id}>
            <div className="proposal-heading">
              <h3>Proposal {index + 1}</h3>
              <button
                className="act alt"
                onClick={() => removeProposal(proposal.id)}
              >
                Remove
              </button>
            </div>

            <label>
              Solution name
              <input
                value={proposal.name}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    name: event.target.value,
                  })
                }
              />
            </label>

            <label>
              Projected leak reduction (%)
              <input
                type="number"
                min="0"
                max="100"
                value={proposal.reduction}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    reduction: Math.min(
                      100,
                      numeric(event.target.value),
                    ),
                  })
                }
              />
            </label>

            <label>
              One-time implementation cost ($)
              <input
                type="number"
                min="0"
                value={proposal.implementationCost}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    implementationCost: numeric(event.target.value),
                  })
                }
              />
            </label>

            <label>
              Ongoing annual cost ($)
              <input
                type="number"
                min="0"
                value={proposal.annualCost}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    annualCost: numeric(event.target.value),
                  })
                }
              />
            </label>

            <label>
              Advantages
              <textarea
                rows={3}
                value={proposal.pros}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    pros: event.target.value,
                  })
                }
                placeholder="What are the benefits of this solution?"
              />
            </label>

            <label>
              Disadvantages and risks
              <textarea
                rows={3}
                value={proposal.cons}
                onChange={(event) =>
                  updateProposal(proposal.id, {
                    cons: event.target.value,
                  })
                }
                placeholder="What could make this solution difficult?"
              />
            </label>

            <h3>Projected financial results</h3>

            <div className="cards">
              <div className="card">
                <small>Leaks prevented annually</small>
                <strong>{number(result.prevented)}</strong>
              </div>
              <div className="card">
                <small>Gross annual savings</small>
                <strong>{money(result.grossSavings)}</strong>
              </div>
              <div className="card">
                <small>Annual net benefit</small>
                <strong>{money(result.annualNet)}</strong>
              </div>
              <div className="card">
                <small>First-year net benefit</small>
                <strong>{money(result.firstYearNet)}</strong>
              </div>
              <div className="card">
                <small>First-year ROI</small>
                <strong>
                  {result.roi === null
                    ? 'N/A'
                    : `${result.roi.toFixed(1)}%`}
                </strong>
              </div>
              <div className="card">
                <small>Estimated payback</small>
                <strong>
                  {result.payback === null
                    ? 'Not reached'
                    : result.payback === 0
                      ? 'No upfront cost'
                      : `${result.payback.toFixed(1)} months`}
                </strong>
              </div>
            </div>

            <small>
              Savings are based on the entered reduction estimate and
              the labor and shipping-upgrade costs above.
            </small>
          </div>
        )
      })}

      <button className="act" onClick={addProposal}>
        + Add another proposed solution
      </button>

      <h2>3. Compare proposed solutions</h2>

      {results.length === 0 ? (
        <p>Add a proposal to compare potential improvements.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Solution</th>
                <th>Reduction</th>
                <th>Setup cost</th>
                <th>Annual net</th>
                <th>First-year net</th>
                <th>Payback</th>
              </tr>
            </thead>
            <tbody>
              {results.map((result) => (
                <tr
                  key={result.id}
                  style={
                    result.id === best?.id
                      ? { fontWeight: 700 }
                      : undefined
                  }
                >
                  <td>{result.name}</td>
                  <td>{result.reduction}%</td>
                  <td>{money(result.implementationCost)}</td>
                  <td>{money(result.annualNet)}</td>
                  <td>{money(result.firstYearNet)}</td>
                  <td>
                    {result.payback === null
                      ? 'Not reached'
                      : result.payback === 0
                        ? 'No upfront cost'
                        : `${result.payback.toFixed(1)} mo.`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {best && (
        <div className="status">
          <strong>Highest projected first-year return:</strong>{' '}
          {best.name}
          <p>
            First-year net benefit: {money(best.firstYearNet)}.
            This is a model-based comparison, not a guarantee that
            the solution will achieve the entered reduction.
          </p>
        </div>
      )}

      <h2>4. Scope and limitations</h2>
      <ul>
        <li>
          Shipping-upgrade exposure is an estimated probability,
          not a confirmed upgrade charge for every shipment.
        </li>
        <li>
          Labor cost represents estimated recovery time multiplied
          by the entered hourly rate.
        </li>
        <li>
          The model does not currently calculate confirmed missed-CPT
          penalties, customer impact, or productivity gains.
        </li>
        <li>
          Implementation and ongoing costs must be researched and
          entered for each proposed solution.
        </li>
      </ul>

      <p>
        <small>
          All financial results are estimates based on user-entered
          assumptions. Validate them against operational records,
          actual labor costs, and finance data before presenting
          them as company savings.
        </small>
      </p>
    </section>
  )
}
