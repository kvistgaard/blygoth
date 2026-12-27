// Times in the reader's own time zone, which is named when a reader points at
// one. Without scripts they stay in the zone of the author, named beside them.
{
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  const days = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone });
  // Three letters for every month: "Sept" is the only one with four.
  const day = (at) => days.format(at).replace("Sept", "Sep");
  const hours = new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone });
  const zones = new Intl.DateTimeFormat("en-GB", { hour: "numeric", timeZoneName: "short", timeZone });
  const zoneAt = (at) => zones.formatToParts(at).find(({ type }) => type === "timeZoneName").value;
  const local = (at) => `${day(at)}, ${hours.format(at)}`;
  const withZone = (at) => `${local(at)}\u00a0${zoneAt(at)}`;

  // Only the times that blygoth wrote, not those in the text of a post.
  for (const element of document.querySelectorAll("time[data-local]")) {
    const at = new Date(element.dateTime);
    // Some browsers hide the zone of their reader and say UTC, so that is always named.
    element.textContent = timeZone === "UTC" ? withZone(at) : local(at);
    element.title = `Your time zone: ${timeZone.replaceAll("_", " ")} (${zoneAt(at)})`;
  }
  for (const link of document.querySelectorAll("a[data-preview]")) {
    link.dataset.when = withZone(new Date(link.dataset.at));
  }
}
