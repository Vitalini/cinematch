---
title: Embed the plot section, not the article lead, for content-based similarity
module: embeddings
date: 2026-11-16
problem_type: best_practice
component: service_layer
severity: high
applies_when: "Similarity must follow what a film is about"
tags: [embeddings, text-source, wikipedia, similarity]
---

# Embed the plot section, not the article lead

**Lesson:** the lead of a film article is 20-35% plot. The rest is production, cast and awards, so vectors from the lead say "same year, same acclaim", not "same story". Use the plot section.

## Evidence
- In 5 leads read by hand, 20-35% of the text was plot.
- The nearest films of The Shining by lead were other films by the same director. By plot they were Shutter Island, Saw and Psycho.
- On the 300 most-linked films, genre overlap of the 5 nearest films: 0.446 with the lead, 0.466 with the plot. On the golden sets Precision@5 rose from 0.625 to 0.663 and from 0.530 to 0.550.

## Practice
Model text = a short fact line plus the first 250 words of the plot section; fall back to the lead when no plot section exists (11,816 of 12,000 films had one).

## Cost
One serial API request per page (3.4 requests/s, rate-limited responses waited out): about an hour for 12,000 films, then a 7m38s rebuild. Make the fetch a resumable setup step with a cache and a time budget, so a rerun costs nothing.

## Tried and dropped
Removing the title from the plot text was measured with a full re-embed and gave no gain.
