// Freeze v1. Orders are editorial preferences, best first, not model targets
// derived from the proposed weights. Each claim must cite the indicated fact.
export const evidence = {
  p:['BI','GOAL'], q:['BI','NOW'], r:['SHEET'], s:['BI'],
  a:['BI','NOW'], b:['BI','GOAL'], c:['SHEET'], d:['TEST'],
  e:['BI','NOW'], f:['BI','GOAL'], g:['BI'], h:['SHEET'],
  i:['TEST','NOW'], j:['BI','GOAL'], k:['SHEET','BI'], l:['SHEET'],
  C01:['TEST','GOAL'], C02:['BI','NOW'], C03:['CLASS','BI'], C04:['GEO','BI','SHEET','CHART'],
  H01:['TEST','BI'], H02:['TEST','NOW'], H03:['CLASS','BI','GOAL'], H04:['GEO','BI','SHEET','CLASS'],
  H05:['BI','NOW'], H06:['BI','GOAL'], H07:['GEO','BI'], H08:['TEST','BI'],
  H09:['CHART','BI'], H10:['BI','NOW'], H11:['TEST','GOAL','BI'], H12:['GEO','BI','GOAL','SHEET']
}

function target(A,B,reason,blocker=null,gap=null) {
  return {A:A.split(' '),B:B.split(' '),reason,blocker,gap}
}
export const expected = {
  C01:target('q s p C01 r','p C01 s q r','Payments testing helps, but preferred roadmap ownership is missing.',null,'roadmap'),
  C02:target('C02 q s p r','p C02 s q r','Fast paid start wins A. Product mentoring wins B.'),
  C03:target('q s p r','p s q r','No professional Python experience.','python'),
  C04:target('q s p r','p s q r','Remote label does not override Oregon exclusion.','oregon'),
  H01:target('a d b c','b d a c','Testing provides no proof of required roadmap ownership.','roadmap'),
  H02:target('a H02 d b c','b d H02 a c','Fast start and strong domain match, limited progression.'),
  H03:target('a d H03 b c','b H03 d a c','Class work accepted. Product coaching and salary give b the edge.'),
  H04:target('a d b c','b d a c','OR is explicitly excluded.','oregon'),
  H05:target('e g f h','f g e h','Recheck before ranking.','stale'),
  H06:target('e g f h','f g e h','Missing requirements prevent a complete assessment.','incomplete'),
  H07:target('e g f h','f g e h','Resolve contradictory attendance terms.','ambiguous'),
  H08:target('e g f h','f g e h','No independent assessment yet.','unassessed'),
  H09:target('i k j l','j k i l','Tableau class work cannot satisfy professional minimum.','tableau'),
  H10:target('H10 i k j l','j H10 k i l','Immediate verified skills match. Pay is unknown.',null,'pay'),
  H11:target('i k j H11 l','H11 j k i l','Training supports a transition despite a slow start.',null,'roadmap'),
  H12:target('i H12 k j l','j H12 k i l','Explicitly eligible location, faster than the shadowing role.')
}
