// Where the page gets live reports. An empty feed means that railroad runs on its timetable.
// BART: its open departures board, with the key BART publishes for everyone (api.bart.gov/docs/overview/examples.aspx).
// Caltrain and SMART: 511.org, which needs a private key, so they go through the small relay in tools/relay-worker.js.
// Once the relay is running, put its address here, such as 'https://trains.example.workers.dev'.
const RELAY = '';
const FEEDS = {
  bart: 'https://api.bart.gov/api/etd.aspx?cmd=etd&orig=ALL&key=MW9S-E7SL-26DU-VV8V&json=y',
  caltrain: RELAY && RELAY + '/caltrain',
  smart: RELAY && RELAY + '/smart',
};
