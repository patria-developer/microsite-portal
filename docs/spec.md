# Product spec: a deployment platform for static microsites

This is the product spec the whole platform is built from. [progress.md](progress.md) says which parts exist today.

## In short

A buyer uploads one HTML file made with an AI agent or any tool they like, or takes a ready-made template from the Market. The portal gives them a preview and a Publish button. On the built-in subdomain path, the Microsite Portal sets up the subdomain and HTTPS under the buyer's domain that was connected during initial setup.

```text
Buyer's own HTML -------+
                        +--> Microsite Portal --> Preview --> Publish
Template from Market ---+                                        |
                                                                 +--> Built-in subdomain
                                                                 +--> Another domain the buyer owns
```

## Product and business model

Buyers can make a static website themselves, also with an AI agent. What this product solves is uploading the website, connecting a domain, turning on HTTPS and publishing it. Market templates give ready-to-use static websites to buyers who want to skip the design work.

The platform is sold as a service that builds and hands over code. Installing the Microsite Portal is the initial setup work. Once the portal is running, the buyer and their team can publish microsites by uploading one HTML file or installing a template from the Market.

Built-in templates come with the platform package. More templates can be offered for free, sold one by one, or provided through a subscription. The product owner and their team manage the catalog and release the templates.

One template purchase covers every microsite in one Microsite Portal installation. Each installation has one installation key, a code that identifies that installation to the Market. The Market checks that key's access rights only when a package is downloaded. Installed packages are not checked again. Every other installation needs its own license. When a buyer moves hosting or restores a backup to a new server, the installation key moves with them and the license stays valid. Buyers can contact support for help with a migration.

After a subscription ends, the buyer can still use templates that are already installed to make new microsites. The buyer can change the design of a single-page template in an external tool and upload the result as one HTML file. Subscription access to templates and to new versions in the Market ends.

Buyers can choose a monthly or a yearly subscription. The seller team turns access on after verifying the payment.

## Two applications

| Application | Used by | What it does |
| --- | --- | --- |
| Template Studio | Seller team | Upload static website packages, check the demo, set versions and prices, release to the Market, and turn access on after payment. |
| Microsite Portal | Buyer and their team | Upload an HTML file or install a package from the Market, see the preview, set up domains, and publish sites, each according to their permissions. |

```text
AI agent / own code ------> Upload HTML file ----------+
HTML from a friend -------> Upload HTML file ----------+
Template Studio -> Market -> Install package ----------+
                                                       v
                                 MICROSITE PORTAL -> Draft
                                                       |
                                                    Preview
                                                       |
                                               Public address choice
                                                       |
                                                    Publish
                                                       |
                                                PUBLIC MICROSITE
```

## Static website packages

- A buyer can upload only one self-contained HTML file for each microsite version in their own Microsite Portal. CSS and browser JavaScript can be included in the HTML. Assets can be included in the file or linked from public URLs. The first version has no separate image upload. That comes in a later version.
- The seller team can upload HTML or ZIP to Template Studio. A Market ZIP package has `index.html` in its root folder and can hold more pages and static assets. A buyer cannot re-upload a Market template that has more than one page as a package after changing it outside the portal. In the first version, the buyer changes such a template through the copy editor.
- The portal provides a sample HTML file and a prompt ready to copy. Buyers can use any tool or AI agent that produces one HTML file that follows the rules.
- The portal checks the type and size of the HTML file before saving the draft. The size limit is set in the portal settings, and the rejection message states the limit that applies. The starting values of the limits in the portal settings and the Studio settings are set from the sizes of real sample files before the platform is released. Archive structure checks apply to the ZIP packages the seller team uploads to the Studio. Previews and public sites are served from an origin separate from the portal's admin area.
- For their own designs, buyers update the HTML in their tool of choice and upload the new file. The portal provides a preview and a version history.
- Buyers can upload an HTML file from a friend if they have the right to use it. Market packages are installed from the catalog according to access rights and the per-installation license.

Sample prompt for buyers:

```text
Make a static website for [name, purpose, audience and language].
Include the sections [list of sections] in the style [visual direction].
If a WhatsApp number is given, use a wa.me link for the contact button.

Export one self-contained index.html file. Use section for the parts of the page.
Mark text that should be editable, such as headings, descriptions and button
labels, with a data-edit attribute, for example <h1 data-edit="title">.
Include CSS and browser JavaScript in the file. Include assets in the file
or use public URLs. The result must be servable as it is, without a build
step or an application server.
```

## Microsite Portal

- **Site list** shows the public address, the domain status and the live version.
- **Upload and preview** takes a file from the buyer or a package from the Market. A new version arrives as a draft to be checked. A draft preview is opened through a preview link, a signed link that is valid for a limited time. Only team members who are signed in to the portal, with the prepare permission or the publish permission, can create a preview link.
- **Copy editor** is available right in the portal.
- **Domains and HTTPS** offers two choices of public address. The buyer can use a built-in subdomain under the install domain, which is the buyer's own domain connected during initial setup, for example `festival.buyer-domain.example`. The buyer can also connect another domain they own, or a subdomain of that other domain.
- **Built-in subdomains** are set up by the portal after the HTML upload. The buyer adds one wildcard DNS record for the install domain during initial setup. After that the portal offers an available name, points the address at the published version, and takes care of HTTPS. The buyer can use built-in subdomains without any further hosting or DNS configuration in the publishing flow. A subdomain name holds only lowercase letters, digits and hyphens. The portal refuses reserved names, such as `www`, `admin`, `mail`, `api` and `portal`. The name of a deleted site can be used again. The portal owner can take a site offline so that its address stops serving the page.
- **Another domain the buyer owns** uses the DNS guide in the portal. The portal shows the status of domain verification and HTTPS for the hosting environment.
- **Publishing** publishes the chosen version after preview. Visitors keep seeing the previous version while the new package is prepared. Members with the publish permission can restore a version from the history.
- **Team access** has three levels. The prepare permission covers upload, the copy editor and preview. The publish permission covers preview, publishing and restoring a version. The portal owner has both permissions and manages domains, team members, buying and installing Market packages, and taking sites offline or deleting them. The portal owner can give the prepare permission and the publish permission to the same person. The activity log records who did each action at those three levels, and when.
- **Contact and sign-up** can use a `wa.me` button with the buyer's number and an opening message set in the static website.

### Copy editor

Buyers can change text that is marked in the HTML with a `data-edit` attribute, for example `<h1 data-edit="title">`, through simple text fields. The attribute's value becomes the field's name in the editor. The sample HTML file, the ready-to-copy prompt and every Market template carry this marker. For a file without markers, the editor shows a message that there is no editable text yet, and how to add markers. A change touches only the chosen text. Layout, styling, scripts and link targets stay as they are in the source HTML. The portal saves the result as a draft that can be previewed, and then published by a member with the publish permission. A new version from an HTML upload or a template update uses the text of its own file. Edits made on an older version stay in that version's history.

```text
Upload HTML / Choose template
              |
              v
           Preview
              |
              v
+-----------------------------------+
| Edit copy                         |
| Title       [ Campus Festival   ] |
| Description [ Event, 14 January ] |
| Button text [ Register Now      ] |
|                    [Save draft]   |
+-----------------------------------+
              |
              v
       Preview draft --> Publish
```

## Template Studio and Market

The seller team uploads HTML or ZIP packages, checks the preview, fills in the catalog details, sets the price and releases versions. The team can make templates for events, product promotions, school admissions, portfolios or campaigns. A Market template shows a demo and whether it is free, sold one by one, or part of the subscription. Only the seller team can upload and release packages to the Market. Buyers install packages from the catalog.

Free templates can be installed right away. Buyers pay for single templates and subscriptions through a static QRIS code. The Market creates an order with a unique amount, which is the price plus a unique order code, then shows the QR code and the amount the buyer has to enter. An order is waiting for verification until the seller team verifies its payment, and it expires if it has not been paid by the deadline the seller team sets. The seller team matches the unique amount against the QRIS transaction history, then turns on access for the buyer's installation by hand in Template Studio. Renewing a subscription uses a new order. Subscription access ends on the last day of the period and comes back once the renewal payment is verified. The system does not use a payment gateway.

### Credit for contributors and supporters

The detail page of a free template shows a **Contributors** credit for those who helped make the template and a **Supported by** credit for people or organizations that supported making it. The seller team fills in the credits per template in the Studio, including name, role, and a link to a profile or site when there is one. The Market shows credits that have been approved for publication and hides the parts that are not filled in.

A new version release is available to install according to the buyer's access rights. Publishing stores a copy of the package and the assets the live version needs. Microsites that are already published keep being served while the Market is unavailable.

## Template Market security

- **Studio access.** Require MFA for seller accounts. The Studio checks permissions on the server for uploads, releases, price changes, license activation and release withdrawal. QRIS activation happens only after the team matches the payment against the transaction history. Record who, when and what changed in an audit log.
- **Upload validation.** Limit file types and sizes, the number of ZIP entries, and the total size after extraction. Each limit is set in the Studio settings, and the rejection message states the limit that was broken. Refuse paths that leave the target folder, symlinks, and server configuration inside a package. Keep uploads in a private area while they are checked. Serve packages only as static files.
- **Browser isolation.** Run Market demos, previews and published sites on an origin separate from the Studio and the portal's admin area, without the admin session cookie. Use a sandbox when a preview is shown inside an iframe.
- **Download rights and integrity.** Check per-installation access rights on the server for paid packages before allowing a download. Verify the digital signature of official packages in the Microsite Portal before installing. Keep the signing key on the seller's side and release changes as a new version.
- **Release withdrawal.** The seller team can withdraw a faulty version from the catalog and stop new installs. Record the reason and show a notice to affected buyers so they can replace the installed version.

Implementation references: [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## Distribution and operations

The first version of the Microsite Portal targets a VPS with Docker. The buyer provides one domain of their own as the install domain and adds one wildcard DNS record during initial setup. Support for shared hosting, including cPanel or other panels, follows in a future version with a list of tested environments. The documentation of the first version holds the requirements and the setup guide for a VPS with Docker.

- Buyers receive the code version and documentation that match their purchase, as a ready-to-install ZIP or a private Git repository. The documentation covers installation, adding the wildcard DNS record and HTTPS for the install domain, configuring other domains, updates, backup and restore.
- Updates to the Microsite Portal and support services are sold separately, as the buyer needs them.

## Implementor's scope

All technical design is left to the implementor, including the stack, the deployment architecture, handling of subdomains and HTTPS, storage, and how licenses are validated. The implementor chooses an approach that meets the product requirements, the security requirements and the install target of the first version. The publishing flow for a buyer's own HTML stays: upload one file, preview, then publish.

## Ready-to-market criteria

1. A buyer can install the Microsite Portal on a VPS with Docker and connect the install domain with one wildcard DNS record.
2. A buyer can upload one HTML file, check the preview, and publish the website with HTTPS without access to the Market. Another domain the buyer owns can be connected through an optional setting.
3. The seller team can upload HTML or ZIP and release a template version. A buyer can install a free package right away, or a paid package after the payment with the unique amount is verified and access is turned on by hand. An order that is not paid by the deadline expires. Subscription access stops on the last day of the period and comes back once the renewal payment is verified.
4. The buyer's team can upload a new version, publish it with the right permission, then restore the previous version. A draft preview can be opened only through a preview link that is still valid, and only team members signed in to the portal can create that link. Members without the publish permission cannot publish or restore a version. Only the portal owner can manage domains and team members, buy and install Market packages, and take a site offline or delete it. The activity log records who did each action, and when.
5. Sites that are already live stay available when the Market cannot be reached. A broken or unsuitable package shows a message on how to fix it, without disturbing the live version. A file over the size limit is refused with a message that states the limit. The size limit can be changed in the portal settings and the Studio settings.
6. Before the Market launches, test that dangerous uploads are refused and that packages outside an installation's rights cannot be reached, and test the integrity check of official packages, the isolation of the admin session from demos, and release withdrawal. After moving hosting or restoring a backup, the installation key stays valid and the buyer can download the packages they have a right to without a new license.
7. A buyer can upload one HTML file and publish it on a built-in subdomain with HTTPS. Once the wildcard DNS record has been added during initial setup, the system sets up the built-in subdomain without any further hosting or DNS configuration by the buyer. The portal refuses subdomain names that are reserved or that break the character rule. The name of a deleted site can be used again. A site the portal owner has taken offline stops being served.
8. The seller team can set contributor and supporter credits in the Studio, then see those credits on the detail page of a free template in the Market.
9. A buyer can change text marked with `data-edit` through the editor. For a file without markers, the editor shows a message with guidance. A new upload uses the text of its own file, and older edits stay in the history of the earlier version. The editor can also change the text of a Market template that has more than one page. The preview shows the text changes with the same layout and links, while the public version keeps running until the draft is published.
