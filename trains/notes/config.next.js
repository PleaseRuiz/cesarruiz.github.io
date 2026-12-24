// Where the page gets live reports. Nothing here is secret: keys that must stay private belong in the relay (tools/relay-worker.js).
/** The relay's address once it is running, such as 'https://trains.example.workers.dev'. Empty: no relay. */
export const RELAY = '';
/** BART's open departures board, with the key BART publishes for everyone (api.bart.gov/docs/overview/examples.aspx). */
export const BART = 'https://api.bart.gov/api/';
export const BART_KEY = 'MW9S-E7SL-26DU-VV8V';
/** The station boards and service notices on Caltrain's own website. Its web server lets any page read them. */
export const CALTRAIN = 'https://www.caltrain.com/gtfs/';
/** Amtrak, Capitol Corridor and Gold Runner train positions, kept by volunteers (amtraker.com). */
export const AMTRAKER = 'https://api-v3.amtraker.com/v3/trains';
