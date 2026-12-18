# Deploy

The site is a Cloudflare Worker with static assets only: no server code and no build step. Everything it serves is in `site/`, committed to Git. Workers Builds watches the GitHub repository and publishes on every push.

**Every push to `main` publishes the site.** That includes the commits made by the monthly update workflow.

## 1. Before the first deploy

* `wrangler.jsonc` sets the Worker name (`over90`), the assets folder (`./site`), the 404 page and trailing-slash handling. Leave the name as it is: Workers Builds fails if the Worker name in the dashboard differs from `name` in this file.
* Run the checks locally, after the setup in the README (Python environment, `npm ci` and `npx playwright install chromium`):

```sh
.venv/bin/python -m pytest -q
npx wrangler dev                 # then open http://127.0.0.1:8787
npx playwright test              # starts wrangler dev itself when port 8787 is free, or uses the one running
```

## 2. Create the Worker and connect GitHub

1. In the Cloudflare dashboard, go to **Workers & Pages**.
2. Select **Create application**, then **GitHub**.
3. If asked, authorize the Cloudflare GitHub app for the `over90` repository only.
4. Select the `over90` repository.
5. Configure the project:
   * Project name: `over90`.
   * Build command: leave empty.
   * Deploy command: `npx wrangler deploy` (the default).
   * Root directory: leave empty.
6. Select **Save and Deploy**.
7. Open the `workers.dev` address shown at the end of the build and check the page.

Workers Builds installs the packages in `package.json` and uses the Wrangler version pinned there.

## 3. Branches and previews

In the Worker, go to **Settings** > **Build** > **Branch control**:

* Production branch: `main`.
* **Enable Preview Builds**: optional. When on, every push to another branch creates a Preview with its own URL (command `npx wrangler preview`, which needs the `previews` block already in `wrangler.jsonc`), and `main` stays untouched.

## 4. Custom domain

The `andreiludescher.com` zone already uses Cloudflare DNS.

1. In the Worker, go to **Settings** > **Domains & Routes** > **Add** > **Custom Domain**.
2. Enter `over90.andreiludescher.com` and select **Add Custom Domain**.
3. Cloudflare creates the DNS record and the certificate. It fails if a CNAME for that name already exists: delete it first.

The redirect from the `.com.br` domain is configured separately.

## 5. Check the deploy

Run these against the live site (or against `http://127.0.0.1:8787` with `wrangler dev`):

```sh
curl -sI https://over90.andreiludescher.com/ | head -n 1                    # 200
curl -sI https://over90.andreiludescher.com/en/ | head -n 1                 # 200
curl -sI https://over90.andreiludescher.com/does-not-exist | head -n 1      # 404
curl -sI https://over90.andreiludescher.com/ | grep -i content-security-policy
curl -sI https://over90.andreiludescher.com/vendor/d3-7.9.2/d3.min.js | grep -i cache-control   # max-age=31536000, immutable
curl -sI https://over90.andreiludescher.com/data/facts.json | grep -i cache-control              # max-age=300
```

Then open the site on a phone and a computer, switch languages and check the month of the data: the line under the big number of the opening chapter ends with it, and the source line at the end of the method chapter ("Como fizemos" / "How we did it") gives it with the date of the last update.

Caching and security headers come from `site/_headers`. HTML gets Cloudflare's default for static assets (revalidated on every visit), data files are cached for 5 minutes and `site/vendor/` for a year, because each library version has its own folder.

## 6. Monthly update

### Automatic

`.github/workflows/monthly-update.yml` runs every Monday at 10:17 UTC and can be started by hand (**Actions** > **monthly-update** > **Run workflow**). It:

1. Asks the Banco Central for the size and date of each SCR.data zip and compares them with `data/manifest.json`.
2. If nothing changed and the release `dados` is complete and was built from the `facts.json` on `main`, stops. If the release is missing (the first run), lacks a file the model reads, or was built from another `facts.json` (after an update by hand), it goes on as if the data had changed. Started by hand, the **force** option rebuilds in any case.
3. If something changed, runs `run_all.py`. The quality gates in `project_docs/quality_log.md` stop the run if a check fails, if a new label is missing from the dictionary, if the latest month goes backwards, or if the SGS check fails: for the newest month, the total, individuals and businesses must each have a value in SGS series 21082, 21084 and 21083, and the gap to it may not move more than 0.3 points from its mean of the previous 12 months. When the SGS has not published the month yet, the run fails and the next Monday tries again.
4. Runs the tests, which also compare the READMEs, the credit memo and the pages with `facts.json`. The run also stops if SGS series 432 or 24369 changed name in the SGS metadata service, or if the Selic started a new cycle after the last row of `data/periods.csv`: then add the new period and its event (with a primary source) to `data/periods.csv` and `data/events.csv` and run the update by hand.
5. Publishes the Power BI Parquet files as the files of the GitHub release `dados` (creating it on the first run), replacing the previous ones.
6. Commits the new outputs to `main`. Workers Builds publishes them.

If any step fails, nothing is committed and GitHub emails you.

The workflow asks for permission to write to the repository itself (`contents: write`). If its push is rejected, check the branch protection rules or rulesets on `main`, and **Settings** > **Actions** > **General** > **Workflow permissions**. After the first automatic commit, check in the Worker's **Deployments** tab that a build started. GitHub turns off scheduled workflows after 60 days without activity in the repository; the monthly commits keep it active. If it was turned off, turn it back on in the **Actions** tab.

After each automatic commit, update your local clones with `git pull`. The Power BI files are not in Git: to run the tests against them after a pull, run `run_all.py` or download the release into `powerbi/data/` (`gh release download dados -D powerbi/data --clobber`); until then the tests that read them are skipped.

Keep release immutability off for this repository (**Settings** > **General** > **Releases**): the workflow rewrites the files of the release `dados` every month.

### By hand

```sh
.venv/bin/python run_all.py
```

1. Read the top of `project_docs/quality_log.md`: every check must pass. Read the alerts and the reclassification table.
2. Run `.venv/bin/python -m pytest -q`.
3. Open the site with `npx wrangler dev` and run `npx playwright test`.
4. Commit and push to `main`.
5. Publish the Power BI files: **Actions** > **monthly-update** > **Run workflow**. The workflow sees that the release `dados` was built from another `facts.json` and rebuilds and publishes it (tick **force** to rebuild in any case).
6. Power BI: when the workflow has finished, pull on Windows, open `powerbi/Over90.pbip`, select **Refresh** and read the Checagem page: every difference against `site/data/facts.json` should be zero, apart from rounding in its last decimal (see `powerbi/README.md`).

## 7. Roll back

In the Worker, go to **Deployments**, select the three dots next to an earlier version and select **Rollback**. Then revert the bad commit in Git, so the next push does not publish it again.
