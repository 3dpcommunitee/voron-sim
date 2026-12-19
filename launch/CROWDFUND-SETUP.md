# Crowdfund setup: GoFundMe or Kickstarter

This guide tells you how to pick a crowdfund site, make the account, and connect it to the launch page.
Fees and rules were checked on 2026-12-18. Check them again before you start, because the sites can change them.

## 1. Compare the two sites

| | GoFundMe | Kickstarter |
|---|---|---|
| Fee (US) | No platform fee. Card fee 2.9% + $0.30 for each donation. Donors can add an optional tip to GoFundMe. | 5% platform fee + card fee (about 3% to 5%). Total about 8% to 10%. |
| If you do not reach the goal | You keep what you got. | All or nothing. If the goal is not reached, nobody is charged and you get $0. |
| Rewards | Not needed. People donate. | Required. You must give backers a reward that you make (for example a print, a name plate, a sticker). |
| Time limit | No end date. You can keep it open. | Fixed time, 1 to 60 days. |
| Review before launch | Fast. You can start the same day. | Kickstarter checks the project first. The project must make something new with a clear end goal. |
| Monthly money ("feed the printer") | Possible, but recurring donations have a 5% fee. | No. One campaign, one goal. |
| Who finds you | Your own links and shares. | Kickstarter has many makers and 3D printer fans who look for new projects. |
| Taxes | Gifts to a person. Ask a tax preparer if the total is large. | Pledges for rewards are income. You pay tax on them. |

## 2. Our choice: GoFundMe first

Reasons:
1. You keep the money even if the $5,000 goal is not reached. With Kickstarter, a miss means $0.
2. Lower fees: about 3% against about 8% to 10%.
3. No rewards to make and ship, so less work for you.
4. It can stay open after the build to feed the printer.

Pick Kickstarter only if you want the extra people that Kickstarter sends, and you are ready to make and ship rewards.
A good later step: when the printer runs, add a monthly site (for example Ko-fi or Open Collective) for filament and power.

## 3. Make the GoFundMe fundraiser

You need: an email address, a phone, your bank account and routing number, and your legal name and address. You must be 18 or older.

1. Go to https://www.gofundme.com and click **Start a GoFundMe**.
2. Category: pick **Community** (or **Creative** if it is shown).
3. Who you raise for: pick **Yourself**.
4. Goal: type **5000**.
5. Title: `The Community Printer: a Voron 2.4 350 the internet runs`
6. Cover photo: use `launch/img/v5-1-mainsail-printing.png` from the repo (or a photo of your printer).
7. Story: copy the text in section 5 below.
8. Make the account with your email. Confirm the email.
9. Click **Set up transfers** (or **Withdrawals**) and add your bank account. Do this before you share the link, so the money can move.
10. Copy the link of the fundraiser (it looks like `https://www.gofundme.com/f/...`).

## 4. Put the link on the launch page

1. Open the repo on GitHub: https://github.com/3dpcommunitee/voron-sim
2. Open `launch/config.js` and click the pencil (Edit).
3. Put your link between the quotes:
   `DONATE_URL: "https://www.gofundme.com/f/your-link",`
4. Put the name of the site:
   `PLATFORM_NAME: "GoFundMe",`
5. Click **Commit changes**. After about 1 minute the page shows the new link.
6. When money comes in, change `RAISED_USD` and `BACKERS` the same way.
7. To show supporter names on the supporters wall, add them to `SUPPORTERS`, like this: `SUPPORTERS: ["mira_k", "Anonymous"],`. Ask each person first if they want their name shown.
8. The simulator's Donate button reads the same `DONATE_URL`, so you set the link only one time.

The launch page is at: https://3dpcommunitee.github.io/voron-sim/launch/

## 5. Story text (copy and paste)

> We are building one real Voron 2.4 350 3D printer that the community runs.
>
> It will print 24/7 on live cameras. You can "feed" it filament and power, vote on what it prints, vote on which filament it uses, and vote on its next upgrade. All of its code is open source on GitHub, and anyone can send a change.
>
> The first part is already done: a free Voron 2.4 350 simulator that runs in your browser, with the real Mainsail interface and real Klipper checks. Try it: https://3dpcommunitee.github.io/voron-sim/
>
> Safety comes first: about a quarter of the money buys fire suppression, air purification and Home Assistant monitoring, because the printer runs 24/7. The rest buys the printer kit, cameras, the website and servers for one year, and the first months of filament and power.
>
> What donors get: a private live stream of the full build, and after calibration and testing, donors control the printer for the first month. The simulator and the download kit stay free for everyone.
>
> We will post every receipt on a public list. Money above the goal goes to the upgrade fund, and the community votes on it.
>
> More: https://3dpcommunitee.github.io/voron-sim/launch/

## 6. If you pick Kickstarter instead

1. Go to https://www.kickstarter.com and click **Start a project**.
2. Category: **Technology** > **3D Printing**.
3. You need: ID, bank account, and a credit or debit card. Kickstarter checks the project before launch (this can take some days).
4. Make 3 to 4 rewards. Examples: $5 your name on the builders wall; $25 a small print from the community printer, mailed; $50 your name on a printed plate inside the printer; $100 you pick one print. Add shipping cost to the mailed rewards.
5. Campaign length: 30 days is normal.
6. Set the goal to the lowest amount that can build the printer. Remember: all or nothing.
7. Put the link in `launch/config.js` the same way (step 4), with `PLATFORM_NAME: "Kickstarter",`.

## 7. Before you share the link

- Ready-to-post text for Reddit, Discord, Facebook and X is in `launch/SOCIAL-POSTS.md`.

- Read the "What do backers get?" answer on the launch page (`launch/index.html`, FAQ). Change it if your rewards are different.
- Check the cost table in `launch/index.html`. Change the prices if your parts list is different. The total must match `GOAL_USD` in `config.js`.
- Share the link on the Voron Discord, r/VORONDesign, r/klippers and r/3Dprinting. Read each place's rules about self-promotion first.

Sources: [GoFundMe fees](https://support.gofundme.com/hc/en-us/articles/203604424), [Kickstarter fees](https://help.kickstarter.com/hc/en-us/articles/115005028634-What-are-the-fees), [Kickstarter project rules](https://help.kickstarter.com/en-us/articles/16236681-can-kickstarter-be-used-to-fund-anything), [Kickstarter all or nothing](https://help.kickstarter.com/en-us/articles/16236582-why-is-funding-all-or-nothing)
