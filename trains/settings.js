// Where the page gets live reports. Nothing here is secret: keys that must stay private belong in the relay (relay/worker.js).
/**
 * The relay's address once it is running, between the two quotation marks: 'https://bay-trains.example.workers.dev'. Nothing between them: no relay,
 * and then Caltrain, SMART, Muni, VTA and the ferries keep to their timetables. (Caltrain's website shows live times too, but its terms do not
 * allow a page like this to read them.)
 */
export const RELAY = '';
/** BART's open departures board, with the key BART publishes for everyone (api.bart.gov/docs/overview/examples.aspx). */
export const BART = 'https://api.bart.gov/api/';
export const BART_KEY = 'MW9S-E7SL-26DU-VV8V';
/** Amtrak, Capitol Corridor and Gold Runner train positions, kept by volunteers (amtraker.com). */
export const AMTRAKER = 'https://api-v3.amtraker.com/v3/trains';
