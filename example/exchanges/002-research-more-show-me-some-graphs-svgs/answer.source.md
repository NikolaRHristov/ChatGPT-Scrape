# Bitcoin crash monitor — December 5, 2026

The deeper research points to three simultaneous problems: a cryptocurrency
security scare, institutional capital withdrawals, and a cascading liquidation
of leveraged positions.

Trump Media's exposure is particularly interesting because its Bitcoin-backed
loans have contractual liquidation thresholds. We can model those mathematically
rather than simply speculate about Trump's wealth.

1. Bitcoin market dashboard

_Latest retrieved BTC price_

$42,256

_StatMuse price snapshot_

_Today's recorded intraday low_

$40,833

_Drawdown from record high_

−66.5%

_Two-day crypto liquidations_

$7B+

_Five-session BTC ETF outflows_

```text

$1.8B
*Daily relative strength index*

```

12.6 / 100

_Deeply oversold_

---

```svelte
*Sources: StatMuse, CryptoSlate, DefiLlama data reported by Coinjuice. Snapshots, not a streaming exchange feed. <Cite refs={["turn551871view3","turn218073view1","turn218073view2"]}/>*
```

### Bitcoin's last 24 hours

$42,256

−18.4%

_Hourly closing prices, December 4–5_

```svelte
      <line x1="42" x2="348" y1={184-(v-40000)/12000*160} y2={184-(v-40000)/12000*160} stroke="currentColor" opacity=".12" strokeDasharray="3 4"/>
```

${v/1000}k

```svelte
    {/each}
    <defs>
      <linearGradient id="btcfill" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor="#ef4444" stopOpacity=".25"/>
        <stop offset="100%" stopColor="#ef4444" stopOpacity=".01"/>
      </linearGradient>
    </defs>`${42+i*12.75} ${184-(v-40000)/12000*160}`).join(" L")+" L348 184 Z"} fill="url(#btcfill)"/>
    <polyline points={[51783.05,51394.41,51065.24,50594.17,50071.70,48869.23,48652,48692.87,47971.56,45960.55,45417.23,43921.96,43273.99,43934.08,44435.14,44568.60,44308.35,44961.03,44838.61,45195.67,44347.66,44121.71,43469.83,41328.11,42256.06].map((v,i)=>`${42+i*12.75},${184-(v-40000)/12000*160}`).join(" ")} fill="none" stroke="#dc2626" strokeWidth="2.4" strokeLinejoin="round"/>

    ,{i:6,t:"19h"},{i:11,t:"Dec 5, 00h"},{i:17,t:"06h"},{i:24,t:"13h"}] as t}

{t.t}

    {/each}
```

*Actual hourly observations from StatMuse

```svelte
. Time labels follow the provider. <Cite ref="turn551871view3"/>*
```

The price is struggling to sustain rebounds. After recovering above $45,000 this
morning, Bitcoin fell below $41,000 before partially recovering again.

2. Anatomy of the liquidation cascade

### Approximately $7 billion liquidated

$7B+

in two days

Long positions

~$6B

Other liquidations

~$1B+

```svelte
*Approximate composition based on Alphractal's liquidation data, reported by CryptoSlate on December 5. <Cite ref="turn218073view1"/>*

1?"#dc2626":"#64748b"} fillOpacity=".08" stroke={i>1?"#dc2626":"#64748b"} strokeOpacity=".6"/>

{label}

      <path d={`M170 ${45+i*58} v14 m-4 -5 l4 5 4 -5`} fill="none" stroke="currentColor" opacity=".5" strokeWidth="1.4"/>
    {/if}
  {/each}
```

Self-reinforcing deleveraging cycle

This feedback loop explains why prices can fall much further than the original
news alone might justify. Forced sellers have less discretion over when they
exit.

3. Institutional money is leaving Bitcoin

US spot Bitcoin ETF net capital flows, in millions of dollars, over the last
five trading sessions.

### −$1.799 billion

_November 30 – December 4, 2026_

````svelte
      <line x1="43" x2="340" y1={51-v*.185} y2={51-v*.185} stroke="currentColor" opacity={v===0?.45:.1} strokeDasharray={v===0?"0":"3 3"}/>

{v}

    {/each}
    ,{d:"Dec 1",v:-314.4},{d:"Dec 2",v:190.2},{d:"Dec 3",v:-715.6},{d:"Dec 4",v:-535.7}] as s,i}

```text

0?51-s.v*.185:51} height={Math.abs(s.v)*.185} width="36" rx="3" fill={s.v>0?"#16a34a":"#dc2626"}/>
0?44-s.v*.185:65+Math.abs(s.v)*.185} fontSize="10" fontWeight="500" textAnchor="middle" fill={s.v>0?"#16a34a":"#dc2626"}>{s.v>0?"+":""}{s.v}

````

{s.d}

    {/each}

_Source: Farside Investors and reported fund-level flows. <Cite
refs={["turn509997search1","turn509997search6","turn218073view2"]}/>_

````

### Where the money is coming out

*December 4 net redemptions — selected funds*

```svelte
  ,{n:"Grayscale GBTC",v:-11.3},{n:"Bitwise BITB",v:-10.5},{n:"Fidelity FBTC",v:0},{n:"Morgan Stanley MSBT",v:3.5},{n:"Grayscale BTC",v:4.3},{n:"ARK 21Shares ARKB",v:6.7}] as s}

{s.n}

0?"success":"secondary"} weight="medium" tabularNums={true}>{s.v>0?"+":s.v<0?"−":""}${Math.abs(s.v).toFixed(1)}M

      <box height={2} radius="full" background={s.v<0?"#dc2626":"#16a34a"} width={`${Math.abs(s.v)/528.4*100}%`}/>

  {/each}

*BlackRock's IBIT accounted for approximately 98.6% of Friday's net ETF outflows. <Cite ref="turn509997search3"/>*
````

These are actual net redemptions, not simply declines in the market value of
fund assets. The distinction matters because redemptions indicate that investors
are withdrawing capital.

---

# Trump's financial exposure

4. Trump Media's Bitcoin-backed debt

The December 2 SEC filing provides more useful information than speculative
social media posts.

```svelte
Trump Media repurchased $883.505 million of outstanding convertible notes on November 30, financing the transaction with cash and new Bitcoin-secured loans. <Cite ref="turn551871view4"/>
```

Coinbase loan

```text

$250M

```

Blockchain.com loan

```text

$200M

```

Total Bitcoin-secured borrowing

```text

$450M

```

Reported margin call payment

```text

$25M

```

```svelte
*SEC filing and December 4 Reuters reporting. The margin call concerns the Blockchain.com loan. <Cite refs={["turn218073search7","turn509997view2"]}/>*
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

5. Interactive Trump Media liquidation simulator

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
```

Simulated Bitcoin price

### =87?"danger":"default"}>${btc.toLocaleString("en-US")}

```svelte
  <slider min={10000} max={100000} step={1} value={btc} onChange={setBtc} marks={[{value:10000,label:"$10k"},{value:40000,label:"$40k"},{value:70000,label:"$70k"},{value:100000,label:"$100k"}]}/>

      <button size="sm" variant={btc===p?"solid":"outline"} color="secondary" onClick={()=>setBtc(p)}>${(p/1000).toFixed(p===42256?2:0)}k</button>
    {/each}
```

---

Additional cash collateral (assumed)

    **${extra}M**

```svelte
  <slider min={0} max={150} step={5} value={extra} onChange={setExtra} marks={[{value:0,label:"$0"},{value:75,label:"$75M"},{value:150,label:"$150M"}]}/>
```

Bitcoin price when loan originated

    **${entry.toLocaleString("en-US")}**

```svelte
  <slider min={55000} max={65000} step={500} value={entry} onChange={setEntry}/>
```

---

_Estimated collateral value_

```text

${collateral.toFixed(2)}M

```

_Loan-to-value ratio_

### =87?"danger":ltv>=74?"warning":"success"}>{ltv.toFixed(1)}%

_Modelled liquidation price_

${Math.round(trigger).toLocaleString("en-US")}

_Extra collateral to reach 87% LTV_

0?"danger":"success"}>${shortfall.toFixed(2)}M

{v}%

```svelte
    {/each}
    <line x1="170" y1="127" x2={170+100*Math.cos(Math.PI+Math.PI*Math.min(ltv,150)/150)} y2={127+100*Math.sin(Math.PI+Math.PI*Math.min(ltv,150)/150)} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
```

=87?"#dc2626":ltv>=74?"#d97706":"#16a34a"} textAnchor="middle">{ltv.toFixed(1)}%

```svelte
{status}
```

### Collateral sensitivity curve

```svelte
      <line x1="43" x2="337" y1={190-v*.32} y2={190-v*.32} stroke="currentColor" opacity=".12" strokeDasharray="3 3"/>
```

${v}M

```svelte
    {/each}

    <line x1="43" x2="337" y1={190-principal/.87*.32} y2={190-principal/.87*.32} stroke="#dc2626" strokeDasharray="5 3" strokeWidth="1.5"/>
    <line x1="43" x2="337" y1={190-principal*.32} y2={190-principal*.32} stroke="#d97706" strokeDasharray="4 3"/>
    <line x1="43" y1={190-(coins*10000/1000000+extra)*.32} x2="337" y2={190-(coins*100000/1000000+extra)*.32} stroke="#2563eb" strokeWidth="2.4"/>
    <line x1={43+(btc-10000)/90000*294} x2={43+(btc-10000)/90000*294} y1="15" y2="190" stroke="currentColor" strokeDasharray="3 3" opacity=".5"/>

=87?"#dc2626":"#2563eb"} stroke="currentColor" strokeWidth=".5"/>
```

${v/1000}k

```svelte
    {/each}
```

Bitcoin price

_Collateral_

_87% LTV limit_

_Principal_

```svelte
  <button block variant="outline" color="secondary" onClick={()=>{setBtc(42256);setExtra(25);setEntry(60000)}}>Reset simulation</button>
```

_The model assumes approximately {Math.round(coins).toLocaleString("en-US")} BTC
pledged at origination, unchanged principal and additional collateral held as
cash. Actual collateral composition and post-margin-call loan balances are
unconfirmed._

The mathematical relationship is:

\[ LTV=\frac{\text{Outstanding debt}}{\text{Collateral market value}}\times100
\]

Crossing the 87% threshold gives the lender liquidation rights under the
reported terms. It does not necessarily mean liquidation has occurred.

6. How much money has Trump personally lost?

Forbes' November 30 investigation provides a breakdown of three of Trump's
cryptocurrency interests.

_Before November election_

_November 30_

```svelte
  ,{n:"WLFI token holdings",old:70,now:20},{n:"TRUMP memecoin interest",old:240,now:110}] as s}
```

        **{s.n}**

−${s.old-s.now}M

```svelte
          <box height={4} background="#94a3b8" width={`${s.old/250*100}%`} radius="sm"/>
```

${s.old}M

```svelte
          <box height={4} background="#dc2626" width={`${s.now/250*100}%`} radius="sm"/>
```

${s.now}M

```svelte
  {/each}
```

---

_Combined previous valuation_

```text

$515M
*Combined remaining valuation*
$220M
*Estimated loss*
$295M
*Percentage decline*

```

57.3%

```svelte
*Forbes, November 30, 2026. These represent estimated personal business and token interests, not the total market capitalizations of the cryptocurrencies. <Cite ref="turn551871view1"/>*
```

### Trump family versus outside investors

```svelte
    <line x1="170" x2="170" y1="20" y2="200" stroke="currentColor" opacity=".4"/>
```

$0

$2B+

Trump family proceeds

−$5.6B+

Outside investor losses

Five major Trump-linked crypto projects

```svelte
*Reuters investigation published November 30 and updated December 2. Investor losses include estimated unrealized losses. Family proceeds are not directly equivalent to net profits. <Cite ref="turn551871view2"/>*
```

This is the fundamental asymmetry. The family has monetized substantial portions
of its cryptocurrency ventures, whereas outside investors remain exposed to
collapsing asset prices.

7. Interactive presidential wealth stress test

What would happen if Trump's remaining cryptocurrency interests collapsed
completely, and his other assets also declined?

```svelte
{@body const [cryptoLoss,setCryptoLoss]=DIL.useState(100)}
{@body const [assetLoss,setAssetLoss]=DIL.useState(0)}
{@body const remainingCrypto=.220*(1-cryptoLoss/100)}
{@body const remainingOther=5.880*(1-assetLoss/100)}
{@body const wealth=remainingCrypto+remainingOther}
```

_Starting net worth — Forbes, November 30_

$6.1 billion

---

Loss of three identified crypto interests

    **{cryptoLoss}%**

```svelte
  <slider min={0} max={100} step={1} value={cryptoLoss} onChange={setCryptoLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
```

Loss of all other net wealth

    **{assetLoss}%**

```svelte
  <slider min={0} max={100} step={1} value={assetLoss} onChange={setAssetLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
```

---

_Hypothetical remaining net worth_

${wealth.toFixed(3)} billion

−${(6.1-wealth).toFixed(3)}B ({((1-wealth/6.1)*100).toFixed(1)}%)

Original net worth

$6.1B

Remaining net worth

```svelte
    <line x1={10+320/6.1} x2={10+320/6.1} y1="68" y2="102" stroke="#dc2626" strokeDasharray="3 2"/>
```

$1B threshold

Billionaire status

    `=1?"success":"danger"}>{wealth>=1?"Retained":"Lost"}`

```svelte
  <button block variant="outline" color="secondary" onClick={()=>{setCryptoLoss(100);setAssetLoss(0)}}>Reset wealth stress test</button>
```

_A simplified sensitivity model, not an audited balance sheet. The $220M covers
the three specifically identified crypto interests; other crypto-linked assets
may be included in the remaining wealth._

Even if those three crypto interests became completely worthless, Trump's
estimated net worth would still be approximately **$5.88 billion**, assuming
everything else remained unchanged.

---

8. Bitcoin technical indicators

### Bitcoin versus key moving averages

```svelte
  ,{n:"20-day moving average",v:59873},{n:"50-day moving average",v:70624},{n:"200-day moving average",v:71037},{n:"100-day moving average",v:75928}] as s,i}

{s.n}
```

        **${s.v.toLocaleString("en-US")}**

```svelte
        <box height={4} radius="sm" background={i===0?"#dc2626":"#64748b"} width={`${s.v/80000*100}%`}/>

  {/each}

*Moving averages through December 4, reported from CryptoQuant data. <Cite ref="turn218073view2"/>*
```

### Relative Strength Index (RSI)

```svelte
  ,{n:"Three-day",v:16.6},{n:"Weekly",v:25.3}] as s}

{s.n}

{s.v}

  {/each}
```

_Oversold (0–30)_

_Neutral_

_Overbought (70–100)_

```svelte
*Indicators through December 4. <Cite ref="turn218073view2"/>*
```

The 50-day moving average has crossed below the 200-day moving average, forming
a bearish technical pattern known as a **death cross**. Meanwhile, RSI indicates
extreme selling pressure.

Extreme oversold conditions can produce violent relief rallies, but they do not
establish that a durable bottom has been reached.

9. Interactive Bitcoin downside and recovery calculator

```svelte
{@body const [target,setTarget]=DIL.useState(30000)}
{@body const [holdings,setHoldings]=DIL.useState("1")}
{@body const amount=Math.max(0,Number(holdings)||0)}
```

Future Bitcoin price scenario

${target.toLocaleString("en-US")}

```svelte
  <slider min={5000} max={150000} step={1000} value={target} onChange={setTarget} marks={[{value:5000,label:"$5k"},{value:50000,label:"$50k"},{value:100000,label:"$100k"},{value:150000,label:"$150k"}]}/>

      <button size="sm" color="secondary" variant={target===p?"solid":"outline"} onClick={()=>setTarget(p)}>${p/1000}k</button>
    {/each}
```

Hypothetical Bitcoin holdings

```svelte
  <input inputType="number" value={holdings} onChange={setHoldings}/>
```

---

_Change from $42,256_

### {target>=42256?"+":""}{((target/42256-1)*100).toFixed(2)}%

_Portfolio value_

```svelte
${(target*amount).toLocaleString("en-US",{maximumFractionDigits:2})}
```

_Profit / loss from reference price_

```svelte
### {target<42256?"−":"+"}${Math.abs((target-42256)*amount).toLocaleString("en-US",{maximumFractionDigits:2})}
```

_Change from $126k record_

### {((target/126000-1)*100).toFixed(2)}%

```svelte
    ,{n:"Reference price",v:42256,c:"#64748b"},{n:"Your scenario",v:target,c:target<42256?"#dc2626":"#16a34a"}] as s,i}

{s.n}

120000?"end":"start"} fill={s.v>120000?"white":"currentColor"} fontSize="10" fontWeight="500">${s.v.toLocaleString("en-US")}

    {/each}
```

_Hypothetical scenarios, not probability-weighted forecasts. Excludes trading
fees, taxes and leverage._

10. What to monitor next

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
    <favicon url="https://sec.gov" size="24px"/>
```

      **SEC — Trump Media regulatory filing**

_Original disclosure of Bitcoin-backed borrowing._

Read filing

---

```svelte
    <favicon url="https://reuters.com" size="24px"/>
```

      **Reuters — Trump Media margin call**

_December 4–5 reporting._

Read investigation

---

```svelte
    <favicon url="https://forbes.com" size="24px"/>
```

      **Forbes — Trump's deteriorating crypto fortune**

_Personal wealth and asset breakdown._

Read valuation

---

```svelte
    <favicon url="https://reuters.com" size="24px"/>
```

      **Reuters — Trump-linked investor losses**

_Comparison of family proceeds and outside investor losses._

Read investigation

---

```svelte
    <favicon url="https://farside.co.uk" size="24px"/>
```

      **Farside Investors — Bitcoin ETF flows**

_Historical daily institutional capital flows._

View dataset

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

---

5. Interactive Trump Media liquidation simulator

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
```

Simulated Bitcoin price

### =87?"danger":"default"}>${btc.toLocaleString("en-US")}

```svelte
  <slider min={10000} max={100000} step={1} value={btc} onChange={setBtc} marks={[{value:10000,label:"$10k"},{value:40000,label:"$40k"},{value:70000,label:"$70k"},{value:100000,label:"$100k"}]}/>

      <button size="sm" variant={btc===p?"solid":"outline"} color="secondary" onClick={()=>setBtc(p)}>${(p/1000).toFixed(p===42256?2:0)}k</button>
    {/each}
```

---

Additional cash collateral (assumed)

    **${extra}M**

```svelte
  <slider min={0} max={150} step={5} value={extra} onChange={setExtra} marks={[{value:0,label:"$0"},{value:75,label:"$75M"},{value:150,label:"$150M"}]}/>
```

Bitcoin price when loan originated

    **${entry.toLocaleString("en-US")}**

```svelte
  <slider min={55000} max={65000} step={500} value={entry} onChange={setEntry}/>
```

---

_Estimated collateral value_

```text

${collateral.toFixed(2)}M

```

_Loan-to-value ratio_

### =87?"danger":ltv>=74?"warning":"success"}>{ltv.toFixed(1)}%

_Modelled liquidation price_

${Math.round(trigger).toLocaleString("en-US")}

_Extra collateral to reach 87% LTV_

0?"danger":"success"}>${shortfall.toFixed(2)}M

{v}%

```svelte
    {/each}
    <line x1="170" y1="127" x2={170+100*Math.cos(Math.PI+Math.PI*Math.min(ltv,150)/150)} y2={127+100*Math.sin(Math.PI+Math.PI*Math.min(ltv,150)/150)} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
```

=87?"#dc2626":ltv>=74?"#d97706":"#16a34a"} textAnchor="middle">{ltv.toFixed(1)}%

```svelte
{status}
```

### Collateral sensitivity curve

```svelte
      <line x1="43" x2="337" y1={190-v*.32} y2={190-v*.32} stroke="currentColor" opacity=".12" strokeDasharray="3 3"/>
```

${v}M

```svelte
    {/each}

    <line x1="43" x2="337" y1={190-principal/.87*.32} y2={190-principal/.87*.32} stroke="#dc2626" strokeDasharray="5 3" strokeWidth="1.5"/>
    <line x1="43" x2="337" y1={190-principal*.32} y2={190-principal*.32} stroke="#d97706" strokeDasharray="4 3"/>
    <line x1="43" y1={190-(coins*10000/1000000+extra)*.32} x2="337" y2={190-(coins*100000/1000000+extra)*.32} stroke="#2563eb" strokeWidth="2.4"/>
    <line x1={43+(btc-10000)/90000*294} x2={43+(btc-10000)/90000*294} y1="15" y2="190" stroke="currentColor" strokeDasharray="3 3" opacity=".5"/>

=87?"#dc2626":"#2563eb"} stroke="currentColor" strokeWidth=".5"/>
```

${v/1000}k

```svelte
    {/each}
```

Bitcoin price

_Collateral_

_87% LTV limit_

_Principal_

```svelte
  <button block variant="outline" color="secondary" onClick={()=>{setBtc(42256);setExtra(25);setEntry(60000)}}>Reset simulation</button>
```

_The model assumes approximately {Math.round(coins).toLocaleString("en-US")} BTC
pledged at origination, unchanged principal and additional collateral held as
cash. Actual collateral composition and post-margin-call loan balances are
unconfirmed._

The mathematical relationship is:

\[ LTV=\frac{\text{Outstanding debt}}{\text{Collateral market value}}\times100
\]

Crossing the 87% threshold gives the lender liquidation rights under the
reported terms. It does not necessarily mean liquidation has occurred.

6. How much money has Trump personally lost?

Forbes' November 30 investigation provides a breakdown of three of Trump's
cryptocurrency interests.

_Before November election_

_November 30_

```svelte
  ,{n:"WLFI token holdings",old:70,now:20},{n:"TRUMP memecoin interest",old:240,now:110}] as s}
```

        **{s.n}**

−${s.old-s.now}M

```svelte
          <box height={4} background="#94a3b8" width={`${s.old/250*100}%`} radius="sm"/>
```

${s.old}M

```svelte
          <box height={4} background="#dc2626" width={`${s.now/250*100}%`} radius="sm"/>
```

${s.now}M

```svelte
  {/each}
```

---

_Combined previous valuation_

```text

$515M
*Combined remaining valuation*
$220M
*Estimated loss*
$295M
*Percentage decline*

```

57.3%

```svelte
*Forbes, November 30, 2026. These represent estimated personal business and token interests, not the total market capitalizations of the cryptocurrencies. <Cite ref="turn551871view1"/>*
```

### Trump family versus outside investors

```svelte
    <line x1="170" x2="170" y1="20" y2="200" stroke="currentColor" opacity=".4"/>
```

$0

$2B+

Trump family proceeds

−$5.6B+

Outside investor losses

Five major Trump-linked crypto projects

```svelte
*Reuters investigation published November 30 and updated December 2. Investor losses include estimated unrealized losses. Family proceeds are not directly equivalent to net profits. <Cite ref="turn551871view2"/>*
```

This is the fundamental asymmetry. The family has monetized substantial portions
of its cryptocurrency ventures, whereas outside investors remain exposed to
collapsing asset prices.

7. Interactive presidential wealth stress test

What would happen if Trump's remaining cryptocurrency interests collapsed
completely, and his other assets also declined?

```svelte
{@body const [cryptoLoss,setCryptoLoss]=DIL.useState(100)}
{@body const [assetLoss,setAssetLoss]=DIL.useState(0)}
{@body const remainingCrypto=.220*(1-cryptoLoss/100)}
{@body const remainingOther=5.880*(1-assetLoss/100)}
{@body const wealth=remainingCrypto+remainingOther}
```

_Starting net worth — Forbes, November 30_

$6.1 billion

---

Loss of three identified crypto interests

    **{cryptoLoss}%**

```svelte
  <slider min={0} max={100} step={1} value={cryptoLoss} onChange={setCryptoLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
```

Loss of all other net wealth

    **{assetLoss}%**

```svelte
  <slider min={0} max={100} step={1} value={assetLoss} onChange={setAssetLoss} marks={[{value:0,label:"0%"},{value:50,label:"50%"},{value:100,label:"100%"}]}/>
```

---

_Hypothetical remaining net worth_

${wealth.toFixed(3)} billion

−${(6.1-wealth).toFixed(3)}B ({((1-wealth/6.1)*100).toFixed(1)}%)

Original net worth

$6.1B

Remaining net worth

```svelte
    <line x1={10+320/6.1} x2={10+320/6.1} y1="68" y2="102" stroke="#dc2626" strokeDasharray="3 2"/>
```

$1B threshold

Billionaire status

    `=1?"success":"danger"}>{wealth>=1?"Retained":"Lost"}`

```svelte
  <button block variant="outline" color="secondary" onClick={()=>{setCryptoLoss(100);setAssetLoss(0)}}>Reset wealth stress test</button>
```

_A simplified sensitivity model, not an audited balance sheet. The $220M covers
the three specifically identified crypto interests; other crypto-linked assets
may be included in the remaining wealth._

Even if those three crypto interests became completely worthless, Trump's
estimated net worth would still be approximately **$5.88 billion**, assuming
everything else remained unchanged.

---

8. Bitcoin technical indicators

### Bitcoin versus key moving averages

```svelte
  ,{n:"20-day moving average",v:59873},{n:"50-day moving average",v:70624},{n:"200-day moving average",v:71037},{n:"100-day moving average",v:75928}] as s,i}

{s.n}
```

        **${s.v.toLocaleString("en-US")}**

```svelte
        <box height={4} radius="sm" background={i===0?"#dc2626":"#64748b"} width={`${s.v/80000*100}%`}/>

  {/each}

*Moving averages through December 4, reported from CryptoQuant data. <Cite ref="turn218073view2"/>*
```

### Relative Strength Index (RSI)

```svelte
  ,{n:"Three-day",v:16.6},{n:"Weekly",v:25.3}] as s}

{s.n}

{s.v}

  {/each}
```

_Oversold (0–30)_

_Neutral_

_Overbought (70–100)_

```svelte
*Indicators through December 4. <Cite ref="turn218073view2"/>*
```

The 50-day moving average has crossed below the 200-day moving average, forming
a bearish technical pattern known as a **death cross**. Meanwhile, RSI indicates
extreme selling pressure.

Extreme oversold conditions can produce violent relief rallies, but they do not
establish that a durable bottom has been reached.

9. Interactive Bitcoin downside and recovery calculator

```svelte
{@body const [target,setTarget]=DIL.useState(30000)}
{@body const [holdings,setHoldings]=DIL.useState("1")}
{@body const amount=Math.max(0,Number(holdings)||0)}
```

Future Bitcoin price scenario

${target.toLocaleString("en-US")}

```svelte
  <slider min={5000} max={150000} step={1000} value={target} onChange={setTarget} marks={[{value:5000,label:"$5k"},{value:50000,label:"$50k"},{value:100000,label:"$100k"},{value:150000,label:"$150k"}]}/>

      <button size="sm" color="secondary" variant={target===p?"solid":"outline"} onClick={()=>setTarget(p)}>${p/1000}k</button>
    {/each}
```

Hypothetical Bitcoin holdings

```svelte
  <input inputType="number" value={holdings} onChange={setHoldings}/>
```

---

_Change from $42,256_

### {target>=42256?"+":""}{((target/42256-1)*100).toFixed(2)}%

_Portfolio value_

```svelte
${(target*amount).toLocaleString("en-US",{maximumFractionDigits:2})}
```

_Profit / loss from reference price_

```svelte
### {target<42256?"−":"+"}${Math.abs((target-42256)*amount).toLocaleString("en-US",{maximumFractionDigits:2})}
```

_Change from $126k record_

### {((target/126000-1)*100).toFixed(2)}%

```svelte
    ,{n:"Reference price",v:42256,c:"#64748b"},{n:"Your scenario",v:target,c:target<42256?"#dc2626":"#16a34a"}] as s,i}

{s.n}

120000?"end":"start"} fill={s.v>120000?"white":"currentColor"} fontSize="10" fontWeight="500">${s.v.toLocaleString("en-US")}

    {/each}
```

_Hypothetical scenarios, not probability-weighted forecasts. Excludes trading
fees, taxes and leverage._

10. What to monitor next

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
    <favicon url="https://sec.gov" size="24px"/>
```

      **SEC — Trump Media regulatory filing**

_Original disclosure of Bitcoin-backed borrowing._

Read filing

---

```svelte
    <favicon url="https://reuters.com" size="24px"/>
```

      **Reuters — Trump Media margin call**

_December 4–5 reporting._

Read investigation

---

```svelte
    <favicon url="https://forbes.com" size="24px"/>
```

      **Forbes — Trump's deteriorating crypto fortune**

_Personal wealth and asset breakdown._

Read valuation

---

```svelte
    <favicon url="https://reuters.com" size="24px"/>
```

      **Reuters — Trump-linked investor losses**

_Comparison of family proceeds and outside investor losses._

Read investigation

---

```svelte
    <favicon url="https://farside.co.uk" size="24px"/>
```

      **Farside Investors — Bitcoin ETF flows**

_Historical daily institutional capital flows._

View dataset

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
