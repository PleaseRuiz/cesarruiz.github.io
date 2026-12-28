# Data terms and credits

## 1. What each source asks

| Source | Terms | What matters here |
|---|---|---|
| BART timetable and departures board | Developer License Agreement, bart.gov | May be used and passed on, "as is". No BART trademarks with the data; BART lists its logo **and the look of its train** as registered trademarks. No BART map |
| Caltrain timetable | Developer License Agreement, caltrain.com/developer-resources | May be used and passed on, "as is". No Caltrain logo or system map |
| Caltrain live boards and notices | Its own website; no developer terms cover them | Readable by any page, cached five minutes. Use sparingly; may stop without notice |
| SFMTA (Muni) timetable | License inside its zip | Its notice must be shown word for word, with its liability disclaimer. No SFMTA or Muni logos or maps |
| San Francisco Bay Ferry timetable | Listed as Open Data Commons Attribution | Name the source and the license |
| VTA, SMART, Golden Gate Ferry, Amtrak, Gold Runner timetables | Published for apps; no separate terms found, some pages could not be reached | Credit by name, no logos |
| Amtraker (live Amtrak, Capitol Corridor, Gold Runner) | Open Data Commons Attribution 1.0, terms of August 19, 2026 | Visible credit linking to amtraker.com in the map's **bottom right corner** (may fold away on small screens or once the map is used). In an "about" box alone is not enough |
| OpenStreetMap by way of Overture Maps | ODbL; CDLA for some layers | "© OpenStreetMap contributors" visible on the map, with a link |
| Heights (AWS / Mapzen terrain tiles) | Tilezen attribution page | Credit USGS and NOAA. Do not imply their approval |
| MapLibre GL JS, Barlow | BSD 3-clause, SIL Open Font License | Keep the license files (both are in vendor/) |
| 511.org | Not used until there is a key; its agreement could not be read | Read before switching the relay on |

## 2. What the page says

In the map's bottom right corner, always there, small: `© OpenStreetMap contributors` (link https://www.openstreetmap.org/copyright) and, while the Amtrak group is on, `Amtrak positions: Amtraker` (link https://amtraker.com).

In "About this map":

> **Whose trains, whose data.** Timetables are the ones BART, Caltrain, SMART, Amtrak, Capitol Corridor, Gold Runner, the SFMTA, VTA, Golden Gate Ferry and San Francisco Bay Ferry publish for apps. Live reports come from BART's open departures board, the station boards on Caltrain's website, and Amtraker (amtraker.com), a volunteer project whose data is open under the Open Data Commons Attribution License. The San Francisco Bay Ferry timetable is made available under the same license.
>
> **The map.** © OpenStreetMap contributors and Overture Maps Foundation. Heights: U.S. Geological Survey and NOAA, by way of Mapzen's terrain tiles. Drawn with MapLibre. Lettering: Barlow.
>
> **Not official.** This is a personal project. No transit agency made, approved or checked it, and their names are here only to say whose trains these are. The agencies give their data as is, without any warranty, and neither they nor their employees, officers, directors and agents are liable for any use of it or of this map. Before you run for a train, check with the railroad.
>
> **San Francisco's notice.** (the `note` in data/muni.json, word for word)

## 3. For the owner to know

1. Caltrain's live reports come from its website's own station pages, not a feed meant for developers. Fine for a personal page that asks about once a minute; it could stop any day, and then Caltrain falls back to the timetable. The 511.org feed would be the official way.
2. The train models are deliberately generic: BART's train design is a registered trademark.
3. 511.org's agreement has not been read (the site could not be reached from here). Read it when you ask for a key.
