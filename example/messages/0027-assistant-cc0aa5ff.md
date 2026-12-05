---
payload_index: 27
message_id: cc0aa5ff-4fc7-4daf-859d-2b1c778c8bf2
role: assistant
content_type: text
chars: 31663
captured_chars: 10835
match: id
---

# Bitcoin crash monitor — December 5, 2026

The deeper research points to three simultaneous problems: a cryptocurrency
security scare, institutional capital withdrawals, and a cascading liquidation
of leveraged positions.

Trump Media's exposure is particularly interesting because its Bitcoin-backed
loans have contractual liquidation thresholds. We can model those mathematically
rather than simply speculate about Trump's wealth.

## 1. Bitcoin market dashboard

```svelte
<card gap={3}>
  <grid columns={2}>
    <grid-item>
      <caption>Latest retrieved BTC price</caption>
      <title size="2xl" color="danger">$42,256</title>
      <caption>StatMuse price snapshot</caption>
    </grid-item>
    <grid-item>
      <caption>Today's recorded intraday low</caption>
      <title size="2xl" color="danger">$40,833</title>
    </grid-item>
    <grid-item>
      <caption>Drawdown from record high</caption>
      <title size="2xl" color="danger">−66.5%</title>
    </grid-item>
    <grid-item>
      <caption>Two-day crypto liquidations</caption>
      <title size="2xl">$7B+</title>
    </grid-item>
    <grid-item>
      <caption>Five-session BTC ETF outflows</caption>
      <title size="2xl" color="danger">$1.8B</title>
    </grid-item>
    <grid-item>
      <caption>Daily relative strength index</caption>
      <title size="2xl">12.6 / 100</title>
      <caption>Deeply oversold</caption>
    </grid-item>
  </grid>
  <divider/>
  <caption>Sources: StatMuse, CryptoSlate, DefiLlama data reported by Coinjuice. Snapshots, not a streaming exchange feed. <Cite refs={["turn551871view3","turn218073view1","turn218073view2"]}/></caption>
</card>
```

### Bitcoin's last 24 hours

```svelte
<card gap={2}>
  <row align="center">
    <title size="xl">$42,256</title>
    <spacer/>
    <text color="danger" weight="medium">−18.4%</text>
  </row>
  <caption>Hourly closing prices, December 4–5</caption>
  <svg viewBox="0 0 360 224" width="100%">
    {#each [40000,43000,46000,49000,52000] as v}
      <line x1="42" x2="348" y1={184-(v-40000)/12000*160} y2={184-(v-40000)/12000*160} stroke="currentColor" opacity=".12" strokeDasharray="3 4"/>
      <text x="35" y={188-(v-40000)/12000*160} fill="currentColor" opacity=".65" fontSize="10" textAnchor="end">${v/1000}k</text>
    {/each}
    <defs>
      <linearGradient id="btcfill" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor="#ef4444" stopOpacity=".25"/>
        <stop offset="100%" stopColor="#ef4444" stopOpacity=".01"/>
      </linearGradient>
    </defs>
    <path d={"M42 184 L"+[51783.05,51394.41,51065.24,50594.17,50071.70,48869.23,48652,48692.87,47971.56,45960.55,45417.23,43921.96,43273.99,43934.08,44435.14,44568.60,44308.35,44961.03,44838.61,45195.67,44347.66,44121.71,43469.83,41328.11,42256.06].map((v,i)=>`${42+i*12.75} ${184-(v-40000)/12000*160}`).join(" L")+" L348 184 Z"} fill="url(#btcfill)"/>
    <polyline points={[51783.05,51394.41,51065.24,50594.17,50071.70,48869.23,48652,48692.87,47971.56,45960.55,45417.23,43921.96,43273.99,43934.08,44435.14,44568.60,44308.35,44961.03,44838.61,45195.67,44347.66,44121.71,43469.83,41328.11,42256.06].map((v,i)=>`${42+i*12.75},${184-(v-40000)/12000*160}`).join(" ")} fill="none" stroke="#dc2626" strokeWidth="2.4" strokeLinejoin="round"/>
    <circle cx="348" cy={184-(42256.06-40000)/12000*160} r="3.5" fill="#dc2626"/>
    {#each [{i:0,t:"Dec 4, 13h"},{i:6,t:"19h"},{i:11,t:"Dec 5, 00h"},{i:17,t:"06h"},{i:24,t:"13h"}] as t}
      <text x={42+t.i*12.75} y="205" fontSize="9" fill="currentColor" textAnchor={t.i===0?"start":t.i===24?"end":"middle"} opacity=".7">{t.t}</text>
    {/each}
  </svg>
  <caption>Actual hourly observations from <Link url="https://www.statmuse.com/money/ask/bitcoin-price-last-7-days">StatMuse</Link>. Time labels follow the provider. <Cite ref="turn551871view3"/></caption>
</card>
```

The price is struggling to sustain rebounds. After recovering above $45,000 this
morning, Bitcoin fell below $41,000 before partially recovering again.

## 2. Anatomy of the liquidation cascade

```svelte
<card gap={3}>
  <title size="lg">Approximately $7 billion liquidated</title>
  <svg viewBox="0 0 340 190" width="100%">
    <circle cx="91" cy="94" r="67" fill="none" stroke="#16a34a" strokeOpacity=".8" strokeWidth="23"/>
    <circle cx="91" cy="94" r="67" fill="none" stroke="#dc2626" strokeWidth="23" strokeDasharray="360.83 420.97" transform="rotate(-90 91 94)"/>
    <text x="91" y="91" fontSize="29" fontWeight="700" fill="currentColor" textAnchor="middle">$7B+</text>
    <text x="91" y="109" fontSize="11" fill="currentColor" opacity=".65" textAnchor="middle">in two days</text>
    <rect x="193" y="48" width="10" height="10" rx="2" fill="#dc2626"/>
    <text x="211" y="58" fontSize="12" fill="currentColor">Long positions</text>
    <text x="193" y="83" fontSize="23" fontWeight="600" fill="currentColor">~$6B</text>
    <rect x="193" y="108" width="10" height="10" rx="2" fill="#16a34a"/>
    <text x="211" y="118" fontSize="12" fill="currentColor">Other liquidations</text>
    <text x="193" y="143" fontSize="23" fontWeight="600" fill="currentColor">~$1B+</text>
  </svg>
  <caption>Approximate composition based on Alphractal's liquidation data, reported by CryptoSlate on December 5. <Cite ref="turn218073view1"/></caption>
</card>

<svg viewBox="0 0 340 302" width="100%">
  {#each ["Cryptography security fears","Investors sell Bitcoin","Collateral values collapse","Margin calls and forced selling","Further downward price pressure"] as label,i}
    <rect x="38" y={5+i*58} width="264" height="40" rx="7" fill={i>1?"#dc2626":"#64748b"} fillOpacity=".08" stroke={i>1?"#dc2626":"#64748b"} strokeOpacity=".6"/>
    <text x="170" y={30+i*58} fill="currentColor" fontSize="12" fontWeight="500" textAnchor="middle">{label}</text>
    {#if i<4}
      <path d={`M170 ${45+i*58} v14 m-4 -5 l4 5 4 -5`} fill="none" stroke="currentColor" opacity=".5" strokeWidth="1.4"/>
    {/if}
  {/each}
  <path d="M302 257 H325 V83 H305" fill="none" stroke="#dc2626" strokeWidth="1.5" strokeDasharray="4 3"/>
  <path d="M310 79 L305 83 L310 87" stroke="#dc2626" strokeWidth="1.5" fill="none"/>
  <text x="170" y="299" fill="currentColor" fontSize="10" opacity=".65" textAnchor="middle">Self-reinforcing deleveraging cycle</text>
</svg>
```

This feedback loop explains why prices can fall much further than the original
news alone might justify. Forced sellers have less discretion over when they
exit.

## 3. Institutional money is leaving Bitcoin

US spot Bitcoin ETF net capital flows, in millions of dollars, over the last
five trading sessions.

```svelte
<card gap={3}>
  <title size="2xl" color="danger">−$1.799 billion</title>
  <caption>November 30 – December 4, 2026</caption>
  <svg viewBox="0 0 350 234" width="100%">
    {#each [200,0,-200,-400,-600,-800] as v}
      <line x1="43" x2="340" y1={51-v*.185} y2={51-v*.185} stroke="currentColor" opacity={v===0?.45:.1} strokeDasharray={v===0?"0":"3 3"}/>
      <text x="36" y={55-v*.185} textAnchor="end" fill="currentColor" fontSize="10" opacity=".65">{v}</text>
    {/each}
    {#each [{d:"Nov 30",v:-423.5},{d:"Dec 1",v:-314.4},{d:"Dec 2",v:190.2},{d:"Dec 3",v:-715.6},{d:"Dec 4",v:-535.7}] as s,i}
      <rect x={56+i*58} y={s.v>0?51-s.v*.185:51} height={Math.abs(s.v)*.185} width="36" rx="3" fill={s.v>0?"#16a34a":"#dc2626"}/>
      <text x={74+i*58} y={s.v>0?44-s.v*.185:65+Math.abs(s.v)*.185} fontSize="10" fontWeight="500" textAnchor="middle" fill={s.v>0?"#16a34a":"#dc2626"}>{s.v>0?"+":""}{s.v}</text>
      <text x={74+i*58} y="222" fontSize="10" textAnchor="middle" fill="currentColor">{s.d}</text>
    {/each}
  </svg>
  <caption>Source: Farside Investors and reported fund-level flows. <Cite refs={["turn509997search1","turn509997search6","turn218073view2"]}/></caption>
</card>
```

### Where the money is coming out

```svelte
<card gap={2}>
  <caption>December 4 net redemptions — selected funds</caption>
  {#each [{n:"BlackRock IBIT",v:-528.4},{n:"Grayscale GBTC",v:-11.3},{n:"Bitwise BITB",v:-10.5},{n:"Fidelity FBTC",v:0},{n:"Morgan Stanley MSBT",v:3.5},{n:"Grayscale BTC",v:4.3},{n:"ARK 21Shares ARKB",v:6.7}] as s}
    <row>
      <text size="sm">{s.n}</text>
      <spacer/>
      <text color={s.v<0?"danger":s.v>0?"success":"secondary"} weight="medium" tabularNums={true}>{s.v>0?"+":s.v<0?"−":""}${Math.abs(s.v).toFixed(1)}M</text>
    </row>
    <box height={2} background="surface-tertiary" radius="full">
      <box height={2} radius="full" background={s.v<0?"#dc2626":"#16a34a"} width={`${Math.abs(s.v)/528.4*100}%`}/>
    </box>
  {/each}
  <caption>BlackRock's IBIT accounted for approximately 98.6% of Friday's net ETF outflows. <Cite ref="turn509997search3"/></caption>
</card>
```

These are actual net redemptions, not simply declines in the market value of
fund assets. The distinction matters because redemptions indicate that investors
are withdrawing capital.

---

# Trump's financial exposure

## 4. Trump Media's Bitcoin-backed debt

The December 2 SEC filing provides more useful information than speculative
social media posts.

```svelte
Trump Media repurchased $883.505 million of outstanding convertible notes on November 30, financing the transaction with cash and new Bitcoin-secured loans. <Cite ref="turn551871view4"/>

<card gap={2}>
  <svg viewBox="0 0 360 264" width="100%">
    <rect x="7" y="12" width="166" height="67" rx="8" fill="#64748b" fillOpacity=".1" stroke="#64748b" strokeOpacity=".6"/>
    <text x="90" y="36" textAnchor="middle" fontSize="12" fill="currentColor">Coinbase loan</text>
    <text x="90" y="61" textAnchor="middle" fontWeight="700" fontSize="23" fill="currentColor">$250M</text>
    <rect x="187" y="12" width="166" height="67" rx="8" fill="#dc2626" fillOpacity=".08" stroke="#dc2626" strokeOpacity=".6"/>
    <text x="270" y="36" textAnchor="middle" fontSize="12" fill="currentColor">Blockchain.com loan</text>
    <text x="270" y="61" textAnchor="middle" fontWeight="700" fontSize="23" fill="#dc2626">$200M</text>
    <path d="M90 79 V105 H180 M270 79 V105 H180 V124" stroke="currentColor" opacity=".5" strokeWidth="1.5" fill="none"/>
    <rect x="46" y="124" width="268" height="58" rx="8" stroke="currentColor" strokeOpacity=".3" fill="#64748b" fillOpacity=".08"/>
    <text x="180" y="145" fontSize="12" textAnchor="middle" fill="currentColor">Total Bitcoin-secured borrowing</text>
    <text x="180" y="169" fontSize="24" fontWeight="700" textAnchor="middle" fill="currentColor">$450M</text>
    <path d="M180 182 V199 m-4 -5 l4 5 4 -5" fill="none" stroke="#dc2626" strokeWidth="1.5"/>
    <rect x="46" y="203" width="268" height="55" rx="8" stroke="#dc2626" strokeOpacity=".7" fill="#dc2626" fillOpacity=".08"/>
    <text x="180" y="225" textAnchor="middle" fontSize="12" fill="currentColor">Reported margin call payment</text>
    <text x="180" y="247" textAnchor="middle" fontSize="23" fontWeight="700" fill="#dc2626">$25M</text>
  </svg>
  <caption>SEC filing and December 4 Reuters reporting. The margin call concerns the Blockchain.com loan. <Cite refs={["turn218073search7","turn509997view2"]}/></caption>
</card>
```

For the Blockchain.com loan, the publicly reported terms are:

| Loan parameter                                                      |    Value |
| ------------------------------------------------------------------- | -------: |
| Original principal                                                  |    $200M |
| Initial loan-to-value (LTV)                                         |      74% |
| Liquidation threshold                                               |  87% LTV |
| Implied initial collateral value                                    | $270.27M |
| Price decline needed to reach liquidation threshold, all else equal |   14.94% |
| Reported margin call transfer                                       |     $25M |

```svelte
<Cite ref="turn551871view0"/>
```

A decline of only around 15% in Bitcoin was sufficient to create liquidation
risk under the initial loan structure.

## 5. Interactive Trump Media liquidation simulator

Adjust Bitcoin's price and the amount of additional collateral to see how the
loan behaves. The calculations update dynamically.

```svelte
{@body const [btc,setBtc]=DIL.useState(42256)}
{@body const [extra,setExtra]=DIL.useState(25)}
{@body const [entry,setEntry]=DIL.useState(60000)}
{@body const principal=200}
{@body const coins=principal*1000000/.74/entry}
{@body const collateral=coins*btc/1000000+extra}
{@body const ltv=principal/collateral*100}
{@body const trigger=(principal/.87-extra)*1000000/coins}
{@body const shortfall=Math.max(0,principal/.87-collateral)}
{@body const status=ltv>=100?"Undercollateralized":ltv>=87?"Above liquidation threshold":ltv>=74?"Elevated collateral risk":"Below initial LTV"}
<card gap={4}>
  <row align="center">
    <text weight="medium">Simulated Bitcoin price</text>
    <spacer/>
    <title size="xl" color={ltv>=87?"danger":"default"}>${btc.toLocaleString("en-US")}</title>
  </row>
  <slider min={10000} max={100000} step={1} value={btc} onChange={setBtc} marks={[{value:10000,label:"$10k"},{value:40000,label:"$40k"},{value:70000,label:"$70k"},{value:100000,label:"$100k"}]}/>
  <row wrap="wrap" gap={1}>
    {#each [20000,30000,40000,42256,50000,60000] as p}
      <button size="sm" variant={btc===p?"solid":"outline"} color="secondary" onClick={()=>setBtc(p)}>${(p/1000).toFixed(p===42256?2:0)}k</button>
    {/each}
  </row>
  <divider/>
  <row>
    <label>Additional cash collateral (assumed)</label>
    <spacer/>
    **${extra}M**
  </row>
  <slider min={0} max={150} step={5} value={extra} onChange={setExtra} marks={[{value:0,label:"$0"},{value:75,label:"$75M"},{value:150,label:"$150M"}]}/>
  <row>
    <label>Bitcoin price when loan originated</label>
    <spacer/>
    **${entry.toLocaleString("en-US")}**
  </row>
  <slider min={55000} max={65000} step={500} value={entry} onChange={setEntry}/>
  <divider/>
  <grid columns={2}>
    <grid-item>
      <caption>Estimated collateral value</caption>
      <title size="xl">${collateral.toFixed(2)}M</title>
    </grid-item>
    <grid-item>
      <caption>Loan-to-value ratio</caption>
      <title size="xl" color={ltv>=87?"danger":ltv>=74?"warning":"success"}>{ltv.toFixed(1)}%</title>
    </grid-item>
    <grid-item>
      <caption>Modelled liquidation price</caption>
      <title size="xl">${Math.round(trigger).toLocaleString("en-US")}</title>
    </grid-item>
    <grid-item>
      <caption>Extra collateral to reach 87% LTV</caption>
      <title size="xl" color={shortfall>0?"danger":"success"}>${shortfall.toFixed(2)}M</title>
    </grid-item>
  </grid>
  <svg viewBox="0 0 340 164" width="100%">
    <path d="M50 127 A120 120 0 0 1 173 7" fill="none" stroke="#16a34a" strokeOpacity=".8" strokeWidth="15"/>
    <path d="M173 7 A120 120 0 0 1 205 12" fill="none" stroke="#d97706" strokeWidth="15"/>
    <path d="M205 12 A120 120 0 0 1 290 127" fill="none" stroke="#dc2626" strokeWidth="15"/>
    {#each [0,74,87,100,150] as v}
      <text x={170+140*Math.cos(Math.PI+Math.PI*v/150)} y={131+140*Math.sin(Math.PI+Math.PI*v/150)} fill="currentColor" textAnchor="middle" fontSize="9">{v}%</text>
    {/each}
    <line x1="170" y1="127" x2={170+100*Math.cos(Math.PI+Math.PI*Math.min(ltv,150)/150)} y2={127+100*Math.sin(Math.PI+Math.PI*Math.min(ltv,150)/150)} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
    <circle cx="170" cy="127" r="6" fill="currentColor"/>
    <text x="170" y="102" fontSize="27" fontWeight="700" fill={ltv>=87?"#dc2626":ltv>=74?"#d97706":"#16a34a"} textAnchor="middle">{ltv.toFixed(1)}%</text>
    <text x="170" y="157" fontSize="12" fontWeight="600" textAnchor="middle" fill="currentColor">{status}</text>
  </svg>
  <title size="md">Collateral sensitivity curve</title>
  <svg viewBox="0 0 350 230" width="100%">
    {#each [0,100,200,300,400,500] as v}
      <line x1="43" x2="337" y1={190-v*.32} y2={190-v*.32} stroke="currentColor" opacity=".12" strokeDasharray="3 3"/>
      <text x="36" y={194-v*.32} textAnchor="end" fill="currentColor" opacity=".7" fontSize="9">${v}M</text>
    {/each}
    <rect x="43" y="15" width={Math.max(0,Math.min(294,(trigger-10000)/90000*294))} height="175" fill="#dc2626" opacity=".07"/>
    <line x1="43" x2="337" y1={190-principal/.87*.32} y2={190-principal/.87*.32} stroke="#dc2626" strokeDasharray="5 3" strokeWidth="1.5"/>
    <line x1="43" x2="337" y1={190-principal*.32} y2={190-principal*.32} stroke="#d97706" strokeDasharray="4 3"/>
    <line x1="43" y1={190-(coins*10000/1000000+extra)*.32} x2="337" y2={190-(coins*100000/1000000+extra)*.32} stroke="#2563eb" strokeWidth="2.4"/>
    <line x1={43+(btc-10000)/90000*294} x2={43+(btc-10000)/90000*294} y1="15" y2="190" stroke="currentColor" strokeDasharray="3 3" opacity=".5"/>
    <circle cx={43+(btc-10000)/90000*294} cy={190-collateral*.32} r="5" fill={ltv>=87?"#dc2626":"#2563eb"} stroke="currentColor" strokeWidth=".5"/>
    {#each [10000,30000,50000,70000,90000] as v}
      <text x={43+(v-10000)/90000*294} y="208" textAnchor="middle" fill="currentColor" fontSize="9">${v/1000}k</text>
    {/each}
    <text x="190" y="226" fill="currentColor" textAnchor="middle" fontSize="10">Bitcoin price</text>
  </svg>
  <row wrap="wrap" gap={3}>
    <row gap={1}><box background="#2563eb" size="9px" radius="sm"/><caption>Collateral</caption></row>
    <row gap={1}><box background="#dc2626" size="9px" radius="sm"/><caption>87% LTV limit</caption></row>
    <row gap={1}><box background="#d97706" size="9px" radius="sm"/><caption>Principal</caption></row>
  </row>
  <button block variant="outline" color="secondary" onClick={()=>{setBtc(42256);setExtra(25);setEntry(60000)}}>Reset simulation</button>
  <caption>The model assumes approximately {Math.round(coins).toLocaleString("en-US")} BTC pledged at origination, unchanged principal and additional collateral held as cash. Actual collateral composition and post-margin-call loan balances are unconfirmed.</caption>
</card>
```

The mathematical relationship is:

\[ LTV=\frac{\text{Outstanding debt}}{\text{Collateral market value}}\times100
\]

Crossing the 87% threshold gives the lender liquidation rights under the
reported terms. It does not necessarily mean liquidation has occurred.

## 6. How much money has Trump personally lost?

Forbes' November 30 investigation provides a breakdown of three of Trump's
cryptocurrency interests.

```svelte
<card gap={3}>
  <row>
    <box background="#94a3b8" size="10px" radius="sm"/>
    <caption>Before November election</caption>
    <box background="#dc2626" size="10px" radius="sm"/>
    <caption>November 30</caption>
  </row>
  {#each [{n:"USD1 stablecoin business stake",old:205,now:90},{n:"WLFI token holdings",old:70,now:20},{n:"TRUMP memecoin interest",old:240,now:110}] as s}
    <box gap={1}>
      <row>
        **{s.n}**
        <spacer/>
        <text color="danger" weight="medium">−${s.old-s.now}M</text>
      </row>
      <row>
        <box flex={1}>
          <box height={4} background="#94a3b8" width={`${s.old/250*100}%`} radius="sm"/>
        </box>
        <text size="sm" tabularNums={true} width="52px" textAlign="end">${s.old}M</text>
      </row>
      <row>
        <box flex={1}>
          <box height={4} background="#dc2626" width={`${s.now/250*100}%`} radius="sm"/>
        </box>
        <text size="sm" tabularNums={true} width="52px" textAlign="end">${s.now}M</text>
      </row>
    </box>
  {/each}
  <divider/>
  <grid columns={2}>
    <grid-item>
      <caption>Combined previous valuation</caption>
      <title size="xl">$515M</title>
    </grid-item>
    <grid-item>
      <caption>Combined remaining valuation</caption>
      <title size="xl">$220M</title>
    </grid-item>
    <grid-item>
      <caption>Estimated loss</caption>
      <title size="xl" color="danger">$295M</title>
    </grid-item>
    <grid-item>
      <caption>Percentage decline</caption>
      <title size="xl" color="danger">57.3%</title>
    </grid-item>
  </grid>
  <caption>Forbes, November 30, 2026. These represent estimated personal business and token interests, not the total market capitalizations of the cryptocurrencies. <Cite ref="turn551871view1"/></caption>
</card>
```

### Trump family versus outside investors

```svelte
<card gap={3}>
  <svg viewBox="0 0 340 242" width="100%">
    <line x1="170" x2="170" y1="20" y2="200" stroke="currentColor" opacity=".4"/>
    <text x="170" y="14" fontSize="10" textAnchor="middle" fill="currentColor">$0</text>
    <rect x="170" y="40" width="50" height="53" rx="4" fill="#16a34a"/>
    <text x="228" y="71" fontSize="16" fontWeight="700" fill="#16a34a">$2B+</text>
    <text x="170" y="32" fill="currentColor" fontSize="11">Trump family proceeds</text>
    <rect x="30" y="139" width="140" height="53" rx="4" fill="#dc2626"/>
    <text x="100" y="171" textAnchor="middle" fontSize="20" fontWeight="700" fill="white">−$5.6B+</text>
    <text x="30" y="130" fontSize="11" fill="currentColor">Outside investor losses</text>
    <text x="170" y="225" fontSize="10" textAnchor="middle" fill="currentColor" opacity=".7">Five major Trump-linked crypto projects</text>
  </svg>
  <caption>Reuters investigation published November 30 and updated December 2. Investor losses include estimated unrealized losses. Family proceeds are not directly equivalent to net profits. <Cite ref="turn551871view2"/></caption>
</card>
```

This is the fundamental asymmetry. The family has monetized substantial portions
of its cryptocurrency ventures, whereas outside investors remain exposed to
collapsing asset prices.

## 7. Interactive presidential wealth stress test

What would happen if Trump's remaining cryptocurrency interests collapsed
completely, and his other assets also declined?

```svelte
{@body const [cryptoLoss,setCryptoLoss]=DIL.useState(100)}
{@body const [assetLoss,setAssetLoss]=DIL.useState(0)}
{@body const remainingCrypto=.220*(1-cryptoLoss/100)}
{@body const remainingOther=5.880*(1-assetLoss/100)}
{@body const wealth=remainingCrypto+remainingOther}
<card gap={3}>
  <caption>Starting net worth — Forbes, November 30</caption>
  <title size="xl">$6.1 billion</title>
  <divider/>
  <row>
    <label>Loss of three identified crypto interests</label>
    <spacer/>
    **{cryptoLoss}%**
  </row>
  <slider min={0} max={100} step={1} value={cryptoLoss} onChange={setCryptoLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
  <row>
    <label>Loss of all other net wealth</label>
    <spacer/>
    **{assetLoss}%**
  </row>
  <slider min={0} max={100} step={1} value={assetLoss} onChange={setAssetLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
  <divider/>
  <caption>Hypothetical remaining net worth</caption>
  <title size="3xl" color={wealth<1?"danger":"default"}>${wealth.toFixed(3)} billion</title>
  <text color="danger">−${(6.1-wealth).toFixed(3)}B ({((1-wealth/6.1)*100).toFixed(1)}%)</text>
  <svg viewBox="0 0 340 124" width="100%">
    <text x="10" y="13" fill="currentColor" fontSize="11">Original net worth</text>
    <rect x="10" y="21" width="320" height="22" rx="4" fill="#64748b" opacity=".65"/>
    <text x="320" y="36" fill="white" textAnchor="end" fontSize="11" fontWeight="600">$6.1B</text>
    <text x="10" y="65" fontSize="11" fill="currentColor">Remaining net worth</text>
    <rect x="10" y="73" width="320" height="22" rx="4" fill="#dc2626" opacity=".13"/>
    <rect x="10" y="73" width={320*remainingOther/6.1} height="22" rx="3" fill="#64748b"/>
    <rect x={10+320*remainingOther/6.1} y="73" width={320*remainingCrypto/6.1} height="22" fill="#d97706"/>
    <line x1={10+320/6.1} x2={10+320/6.1} y1="68" y2="102" stroke="#dc2626" strokeDasharray="3 2"/>
    <text x={10+320/6.1} y="116" fontSize="10" textAnchor="middle" fill="#dc2626">$1B threshold</text>
  </svg>
  <row>
    <text weight="medium">Billionaire status</text>
    <spacer/>
    <badge color={wealth>=1?"success":"danger"}>{wealth>=1?"Retained":"Lost"}</badge>
  </row>
  <button block variant="outline" color="secondary" onClick={()=>{setCryptoLoss(100);setAssetLoss(0)}}>Reset wealth stress test</button>
  <caption>A simplified sensitivity model, not an audited balance sheet. The $220M covers the three specifically identified crypto interests; other crypto-linked assets may be included in the remaining wealth.</caption>
</card>
```

Even if those three crypto interests became completely worthless, Trump's
estimated net worth would still be approximately **$5.88 billion**, assuming
everything else remained unchanged.

---

# 8. Bitcoin technical indicators

```svelte
<card gap={3}>
  <title size="lg">Bitcoin versus key moving averages</title>
  {#each [{n:"Current reference price",v:42256},{n:"20-day moving average",v:59873},{n:"50-day moving average",v:70624},{n:"200-day moving average",v:71037},{n:"100-day moving average",v:75928}] as s,i}
    <box gap={1}>
      <row>
        <text size="sm">{s.n}</text>
        <spacer/>
        **${s.v.toLocaleString("en-US")}**
      </row>
      <box height={4} radius="sm" background="surface-tertiary">
        <box height={4} radius="sm" background={i===0?"#dc2626":"#64748b"} width={`${s.v/80000*100}%`}/>
      </box>
    </box>
  {/each}
  <caption>Moving averages through December 4, reported from CryptoQuant data. <Cite ref="turn218073view2"/></caption>
</card>

<card gap={2}>
  <title size="md">Relative Strength Index (RSI)</title>
  {#each [{n:"Daily",v:12.6},{n:"Three-day",v:16.6},{n:"Weekly",v:25.3}] as s}
    <row>
      <text>{s.n}</text>
      <spacer/>
      <text color="danger" weight="medium">{s.v}</text>
    </row>
    <svg viewBox="0 0 320 24" width="100%">
      <rect x="5" y="7" width="93" height="10" rx="3" fill="#dc2626" opacity=".55"/>
      <rect x="98" y="7" width="124" height="10" fill="#94a3b8" opacity=".45"/>
      <rect x="222" y="7" width="93" height="10" rx="3" fill="#16a34a" opacity=".55"/>
      <circle cx={5+310*s.v/100} cy="12" r="6" fill="currentColor" stroke="white" strokeWidth="1.4"/>
    </svg>
  {/each}
  <row justify="between">
    <caption>Oversold (0–30)</caption>
    <caption>Neutral</caption>
    <caption>Overbought (70–100)</caption>
  </row>
  <caption>Indicators through December 4. <Cite ref="turn218073view2"/></caption>
</card>
```

The 50-day moving average has crossed below the 200-day moving average, forming
a bearish technical pattern known as a **death cross**. Meanwhile, RSI indicates
extreme selling pressure.

Extreme oversold conditions can produce violent relief rallies, but they do not
establish that a durable bottom has been reached.

# 9. Interactive Bitcoin downside and recovery calculator

```svelte
{@body const [target,setTarget]=DIL.useState(30000)}
{@body const [holdings,setHoldings]=DIL.useState("1")}
{@body const amount=Math.max(0,Number(holdings)||0)}
<card gap={3}>
  <row>
    <label>Future Bitcoin price scenario</label>
    <spacer/>
    <title size="xl">${target.toLocaleString("en-US")}</title>
  </row>
  <slider min={5000} max={150000} step={1000} value={target} onChange={setTarget} marks={[{value:5000,label:"$5k"},{value:50000,label:"$50k"},{value:100000,label:"$100k"},{value:150000,label:"$150k"}]}/>
  <row wrap="wrap" gap={1}>
    {#each [10000,20000,30000,40000,60000,100000,126000] as p}
      <button size="sm" color="secondary" variant={target===p?"solid":"outline"} onClick={()=>setTarget(p)}>${p/1000}k</button>
    {/each}
  </row>
  <label>Hypothetical Bitcoin holdings</label>
  <input inputType="number" value={holdings} onChange={setHoldings}/>
  <divider/>
  <grid columns={2}>
    <grid-item>
      <caption>Change from $42,256</caption>
      <title size="xl" color={target<42256?"danger":"success"}>{target>=42256?"+":""}{((target/42256-1)*100).toFixed(2)}%</title>
    </grid-item>
    <grid-item>
      <caption>Portfolio value</caption>
      <title size="xl">${(target*amount).toLocaleString("en-US",{maximumFractionDigits:2})}</title>
    </grid-item>
    <grid-item>
      <caption>Profit / loss from reference price</caption>
      <title size="lg" color={target<42256?"danger":"success"}>{target<42256?"−":"+"}${Math.abs((target-42256)*amount).toLocaleString("en-US",{maximumFractionDigits:2})}</title>
    </grid-item>
    <grid-item>
      <caption>Change from $126k record</caption>
      <title size="lg" color={target<126000?"danger":"success"}>{((target/126000-1)*100).toFixed(2)}%</title>
    </grid-item>
  </grid>
  <svg viewBox="0 0 340 134" width="100%">
    {#each [{n:"Historical peak",v:126000,c:"#64748b"},{n:"Reference price",v:42256,c:"#64748b"},{n:"Your scenario",v:target,c:target<42256?"#dc2626":"#16a34a"}] as s,i}
      <text x="5" y={12+i*44} fontSize="11" fill="currentColor">{s.n}</text>
      <rect x="5" y={18+i*44} width={330*s.v/150000} height="18" rx="3" fill={s.c}/>
      <text x={Math.min(330*s.v/150000+12,335)} y={31+i*44} textAnchor={s.v>120000?"end":"start"} fill={s.v>120000?"white":"currentColor"} fontSize="10" fontWeight="500">${s.v.toLocaleString("en-US")}</text>
    {/each}
  </svg>
  <caption>Hypothetical scenarios, not probability-weighted forecasts. Excludes trading fees, taxes and leverage.</caption>
</card>
```

## 10. What to monitor next

| Indicator                              | Why it matters                                      |
| -------------------------------------- | --------------------------------------------------- |
| BTC below $40,000                      | Further collateral stress                           |
| ETF net redemptions                    | Sustained institutional selling                     |
| Trump Media SEC filings                | Additional financing, sales or collateral transfers |
| USD1 stablecoin reserves               | Pressure on Trump's stablecoin business             |
| WLFI token price                       | Future monetization potential                       |
| December 9 Federal Reserve decision    | Liquidity and monetary policy                       |
| December 10 US inflation report        | Interest-rate expectations                          |
| Bitcoin quantum-resistance development | Long-term security confidence                       |

### Primary research sources

```svelte
<box gap={3}>
  <row align="start">
    <favicon url="https://sec.gov" size="24px"/>
    <box flex={1} gap=1>
      **SEC — Trump Media regulatory filing**
      <caption>Original disclosure of Bitcoin-backed borrowing.</caption>
      <Link url={turn218073search7.url.uri}>Read filing</Link>
    </box>
  </row>
  <divider/>
  <row align="start">
    <favicon url="https://reuters.com" size="24px"/>
    <box flex={1} gap=1>
      **Reuters — Trump Media margin call**
      <caption>December 4–5 reporting.</caption>
      <Link url={turn889481news20.url.uri}>Read investigation</Link>
    </box>
  </row>
  <divider/>
  <row align="start">
    <favicon url="https://forbes.com" size="24px"/>
    <box flex={1} gap=1>
      **Forbes — Trump's deteriorating crypto fortune**
      <caption>Personal wealth and asset breakdown.</caption>
      <Link url={turn218073search2.url.uri}>Read valuation</Link>
    </box>
  </row>
  <divider/>
  <row align="start">
    <favicon url="https://reuters.com" size="24px"/>
    <box flex={1} gap=1>
      **Reuters — Trump-linked investor losses**
      <caption>Comparison of family proceeds and outside investor losses.</caption>
      <Link url={turn218073news36.url.uri}>Read investigation</Link>
    </box>
  </row>
  <divider/>
  <row align="start">
    <favicon url="https://farside.co.uk" size="24px"/>
    <box flex={1} gap=1>
      **Farside Investors — Bitcoin ETF flows**
      <caption>Historical daily institutional capital flows.</caption>
      <Link url={turn509997search1.url.uri}>View dataset</Link>
    </box>
  </row>
</box>
```

**Conclusion:** The immediate financial vulnerability appears to be Trump's
corporate cryptocurrency exposure rather than his personal solvency. Trump
Media's leveraged Bitcoin holdings, World Liberty Financial's declining token
valuations and stablecoin redemptions warrant particular attention.

**Research limitations:** Prices vary between exchanges and observation times.
The $6.1 billion wealth valuation is specifically dated November 30, not a
verified December 5 real-time estimate. I used an assumed $60,000
loan-origination Bitcoin price and simplified collateral treatment in the
adjustable models. The actual post-margin-call loan position has not been
independently established, and the graphs use retrieved data snapshots rather
than continuous live feeds.
