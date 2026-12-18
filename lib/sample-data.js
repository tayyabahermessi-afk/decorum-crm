// Sample network for "Try with sample data": the people from the Decorum design,
// with conversations spread over the year so every screen has something to show.
// Nothing here touches Gmail or the AI.

const d = (year, month, day, hour = 10) => new Date(Date.UTC(year, month - 1, day, hour - 5, 0)).toISOString();

export function buildSampleData(now = new Date()) {
  const Y = now.getFullYear();
  const me = { email: 'alex@example.com', signature: 'Alex Morgan\nChief Executive' };

  // Priya: 46 emails across the year (Feb 3, Mar 4, Apr 3, May 5, Jun 8, Jul 9, Aug 8, Sep 5, Oct 1).
  const priyaKey = [
    { date: d(Y, 4, 22), dir: 'in', subject: 'Someone you should meet', category: 'fyi', oneLine: 'She introduced you to Tom Lindqvist at Harbor & Co.', body: 'Hi Alex,\n\nI think you should meet Tom Lindqvist, who runs engineering at Harbor & Co. He is looking for exactly what you did for us. I have copied him here.\n\nPriya' },
    { date: d(Y, 8, 20), dir: 'in', subject: 'Launch review', category: 'fyi', oneLine: 'You agreed the launch met its goals.', body: 'Hi Alex,\n\nThe numbers are in and the launch hit every goal we set. Thank you for steering it. The team is thrilled.\n\nPriya' },
    { date: d(Y, 9, 12), dir: 'in', subject: 'Spring project idea', category: 'fyi', oneLine: 'She described a second product line launching in April.', body: 'Hi Alex,\n\nWe are planning a second product line for April and I would love your help again. Happy to share more once the board signs off.\n\nPriya' },
    { date: d(Y, 9, 13), dir: 'out', subject: 'Re: Spring project idea', category: 'wait', oneLine: 'You asked her for an outline of the spring project.', body: 'Hi Priya,\n\nThat sounds great. Could you send me a short outline of the spring project when you have it, so I can plan the team?\n\nAlex' },
    { date: d(Y, 9, 29), dir: 'out', subject: 'Retainer for next year', category: 'fyi', oneLine: 'You sent next year\'s terms, with the retainer due in January.', body: 'Hi Priya, here are the terms for next year. They\'re the same as this year, with the retainer due in January. Let me know if anything needs changing.' },
    { date: d(Y, 10, 1), dir: 'in', subject: 'Re: Retainer for next year', category: 'reply', needs: 'A yes or no on splitting the retainer across two quarters.', oneLine: 'She asked to split the payments. No reply sent yet.', body: 'Thanks, this all looks good. One question: could we split the retainer across two quarters? January is tight for us after the launch. Everything else is fine, and I would love to talk about the spring project too.' },
  ];
  const fill = { 2: 3, 3: 4, 4: 2, 5: 5, 6: 8, 7: 9, 8: 7, 9: 2 };
  const fillerSubjects = ['Weekly check-in', 'Launch plan', 'Design review notes', 'Timeline update', 'Feedback on the draft', 'Quick question', 'Next steps', 'Kickoff agenda', 'Status update'];
  const priyaFill = [];
  for (const [month, n] of Object.entries(fill)) {
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 'out' : 'in';
      const subj = fillerSubjects[(Number(month) + i) % fillerSubjects.length];
      priyaFill.push({ date: d(Y, Number(month), 2 + i * 3), dir, subject: subj, category: 'fyi', done: 1,
        oneLine: dir === 'in' ? 'Priya shared an update on the Loomwork launch.' : 'You replied with next steps.',
        body: dir === 'in' ? 'Hi Alex,\n\nQuick update on the launch work this week. All on track.\n\nPriya' : 'Thanks Priya, all clear. Speak soon.\n\nAlex' });
    }
  }

  const people = [
    {
      name: 'Priya Raman', title: 'Founder', org: 'Loomwork', email: 'priya@loomwork.example', category: 'Client', importance: 5, health: 42,
      summary: 'Priya runs Loomwork and has been a client since February. You were in touch every week over the summer. Contact slowed in September and stopped after a question went unanswered.',
      reasons: ['She is waiting on you: she asked whether the retainer can be split across two quarters (Oct 1).', 'She wants to keep working together: she raised a second project for the spring (Sep 12).', 'She is an active client with a January renewal, and she introduced you to Tom Lindqvist (Apr 22).'],
      nextStep: 'Answer her retainer question',
      draft: { subject: 'Re: Retainer for next year', why: 'She asked on Oct 1 whether the retainer could be split across two quarters and got no reply. Her renewal is due in January.', body: 'Hi Priya, I\'m sorry this slipped. I\'d like to talk through the retainer and your spring project before the January renewal. Do you have 20 minutes next week?\n\nAlex' },
      messages: [...priyaFill, ...priyaKey],
    },
    {
      name: 'Daniel Reyes', title: 'Partnerships', org: 'Northgate Labs', email: 'daniel@northgate.example', category: 'Partner', importance: 5, health: 58,
      summary: 'Daniel leads partnerships at Northgate Labs and is co-running a January workshop with you. He is waiting on you to confirm the date so he can book the venue.',
      reasons: ['He asked you to confirm the workshop date (Dec 14).', 'Steady two-way contact over the last three months.'],
      nextStep: 'Confirm the workshop date',
      draft: { subject: 'Re: January workshop', why: 'He needs a confirmed date to book the venue before the holidays.', body: 'Hi Daniel, thanks for the nudge. Thursday 15 January works for us. Please go ahead and book the venue, and send me anything you need for the agenda.\n\nAlex' },
      messages: [
        { date: d(Y, 10, 6), dir: 'in', subject: 'Workshop idea', category: 'fyi', done: 1, oneLine: 'He proposed a joint workshop in January.', body: 'Hi Alex, what if we ran a joint workshop for both our customers in January?\n\nDaniel' },
        { date: d(Y, 10, 7), dir: 'out', subject: 'Re: Workshop idea', category: 'fyi', oneLine: 'You said yes to the joint workshop.', body: 'Love it, Daniel. Let\'s do it.\n\nAlex' },
        { date: d(Y, 11, 18), dir: 'in', subject: 'Workshop agenda', category: 'fyi', done: 1, oneLine: 'He shared a first agenda.', body: 'First agenda attached, have a look when you can.\n\nDaniel' },
        { date: d(Y, 12, 14), dir: 'in', subject: 'January workshop', category: 'reply', needs: 'A confirmed date so he can book the venue.', oneLine: 'He needs a confirmed date to book the venue.', body: 'Hi Alex,\n\nCould you confirm the date for the January workshop? I would like to book the venue before everyone leaves for the holidays. Thursday 15th or Tuesday 20th both work for us.\n\nDaniel' },
      ],
    },
    {
      name: 'Elena Duarte', title: 'Partner', org: 'Brightline Capital', email: 'elena@brightline.example', category: 'Investor', importance: 5, health: 55,
      summary: 'Elena is a partner at Brightline Capital and one of your investors. She asked for the year-end update ahead of their December partner meeting.',
      reasons: ['She asked for the year-end investor update (Dec 2).', 'Regular quarterly updates have kept the relationship strong.'],
      nextStep: 'Send the year-end update',
      draft: { subject: 'Year-end update', why: 'Her partner meeting is coming up and she asked for the update on Dec 2.', body: 'Hi Elena, here is our year-end update ahead of your partner meeting. Headlines: revenue grew 3x, we added two enterprise clients and runway is 22 months. Happy to walk you through it this week.\n\nAlex' },
      messages: [
        { date: d(Y, 6, 30), dir: 'out', subject: 'Q2 investor update', category: 'fyi', oneLine: 'You sent the Q2 update.', body: 'Hi Elena, our Q2 update is below.\n\nAlex' },
        { date: d(Y, 9, 30), dir: 'out', subject: 'Q3 investor update', category: 'fyi', oneLine: 'You sent the Q3 update.', body: 'Hi Elena, our Q3 update is below.\n\nAlex' },
        { date: d(Y, 10, 2), dir: 'in', subject: 'Re: Q3 investor update', category: 'fyi', done: 1, oneLine: 'She congratulated you on the quarter.', body: 'Great quarter, Alex. Well done to the team.\n\nElena' },
        { date: d(Y, 12, 2), dir: 'in', subject: 'Year-end update', category: 'action', needs: 'The year-end investor update before her partner meeting.', oneLine: 'She asked for the year-end update before her partner meeting.', body: 'Hi Alex,\n\nCould you send the year-end update before our partner meeting on the 19th? A one-pager is fine.\n\nElena' },
      ],
    },
    {
      name: 'Nadia Haddad', title: 'COO', org: 'Crestway', email: 'nadia@crestway.example', category: 'Partner', importance: 4, health: 64,
      summary: 'Nadia is COO at Crestway. You worked closely on a pilot in the spring, but you have not been in touch since early September.',
      reasons: ['No contact since Sep 8 for a key partner.', 'The spring pilot went well.'],
      nextStep: 'Suggest a call in January',
      draft: { subject: 'A call in January?', why: 'It has been over three months since you spoke, and the pilot went well.', body: 'Hi Nadia, it has been a while since the pilot wrapped up and I have been thinking about what a second phase could look like. Could we find 30 minutes in January to catch up?\n\nAlex' },
      messages: [
        { date: d(Y, 4, 10), dir: 'in', subject: 'Pilot kickoff', category: 'fyi', done: 1, oneLine: 'She kicked off the pilot.', body: 'Excited to get started.\n\nNadia' },
        { date: d(Y, 6, 20), dir: 'in', subject: 'Pilot results', category: 'fyi', done: 1, oneLine: 'She shared strong pilot results.', body: 'The pilot results are in and they look strong.\n\nNadia' },
        { date: d(Y, 9, 8), dir: 'out', subject: 'Thank you', category: 'fyi', oneLine: 'You thanked her for the pilot.', body: 'Thanks again for a great pilot, Nadia.\n\nAlex' },
      ],
    },
    {
      name: 'Sam Whitaker', title: 'Independent advisor', org: '', email: 'sam@whitaker.example', category: 'Advisor', importance: 4, health: 86,
      summary: 'Sam is an independent advisor who meets you monthly. Contact is regular and friendly, and you have a Q1 planning call booked.',
      reasons: ['Regular monthly contact.', 'Q1 planning call already booked.'],
      nextStep: 'Nothing needed',
      draft: { subject: 'Q1 planning call', why: 'A short note ahead of your planning call.', body: 'Hi Sam, looking forward to our Q1 planning call. I will send the agenda the day before.\n\nAlex' },
      messages: [
        { date: d(Y, 11, 12), dir: 'in', subject: 'Monthly catch-up', category: 'fyi', done: 1, oneLine: 'Monthly catch-up notes.', body: 'Good catching up today.\n\nSam' },
        { date: d(Y, 12, 16), dir: 'in', subject: 'Q1 planning call', category: 'fyi', done: 1, oneLine: 'He confirmed the Q1 planning call.', body: 'Confirmed for the 8th. Looking forward to it.\n\nSam' },
      ],
    },
    {
      name: 'Ravi Menon', title: 'Principal', org: 'Oakline Ventures', email: 'ravi@oakline.example', category: 'Investor', importance: 4, health: 80,
      summary: 'Ravi is a principal at Oakline Ventures and is tracking your next round. He replies quickly and keeps the door open.',
      reasons: ['Recent friendly contact (Dec 9).', 'Interested in your next round.'],
      nextStep: 'Nothing needed',
      draft: { subject: 'Thanks', why: 'A light touch to keep him warm before the next round.', body: 'Hi Ravi, thanks for the intro last week. I will keep you posted on our plans for the new year.\n\nAlex' },
      messages: [
        { date: d(Y, 11, 20), dir: 'out', subject: 'Quick intro?', category: 'fyi', oneLine: 'You asked for an intro.', body: 'Hi Ravi, would you be open to introducing me to the team at Fernway?\n\nAlex' },
        { date: d(Y, 12, 9), dir: 'in', subject: 'Re: Quick intro?', category: 'fyi', done: 1, oneLine: 'He made the intro.', body: 'Done, you should have it now.\n\nRavi' },
      ],
    },
    {
      name: 'Maya Okafor', title: 'Design lead', org: 'Fernhill Studio', email: 'maya@fernhill.example', category: 'Vendor', importance: 3, health: 52,
      summary: 'Maya leads design at Fernhill Studio, your agency for the rebrand. She cannot start until she has the brief.',
      reasons: ['She is waiting for the rebrand brief (Dec 3).'],
      nextStep: 'Send the rebrand brief',
      draft: { subject: 'Rebrand brief', why: 'Her team is blocked until they have the brief.', body: 'Hi Maya, sorry for the wait. The rebrand brief is attached. The main goal is a calmer, more premium feel. Let me know what else you need to get started.\n\nAlex' },
      messages: [
        { date: d(Y, 11, 25), dir: 'out', subject: 'Rebrand', category: 'fyi', oneLine: 'You confirmed Fernhill for the rebrand.', body: 'Hi Maya, we would love Fernhill to lead our rebrand.\n\nAlex' },
        { date: d(Y, 12, 3), dir: 'in', subject: 'Rebrand brief', category: 'action', needs: 'The rebrand brief so her team can start.', oneLine: 'She needs the brief to start.', body: 'Hi Alex, we are ready to go as soon as we have the brief.\n\nMaya' },
      ],
    },
    {
      name: 'Tom Lindqvist', title: 'Engineering', org: 'Harbor & Co', email: 'tom@harbor.example', category: 'Client', importance: 3, health: 62,
      summary: 'Tom runs engineering at Harbor & Co and came to you through Priya. He mentioned a new team in August, and you have not spoken since.',
      reasons: ['No contact since Aug 14.', 'Introduced by Priya Raman.'],
      nextStep: 'Check in about his new team',
      draft: { subject: 'How is the new team?', why: 'He mentioned building a new team in August.', body: 'Hi Tom, I hope the new team is settling in well. If it would help to compare notes on how we set up ours, I would be glad to find a time.\n\nAlex' },
      messages: [
        { date: d(Y, 5, 2), dir: 'in', subject: 'Intro call', category: 'fyi', done: 1, oneLine: 'He booked an intro call.', body: 'Thanks for the call, Alex.\n\nTom' },
        { date: d(Y, 8, 14), dir: 'in', subject: 'New team', category: 'fyi', done: 1, oneLine: 'He is building a new platform team.', body: 'We are building a new platform team this autumn.\n\nTom' },
      ],
    },
    {
      name: 'Aisha Bello', title: 'Director', org: 'Civic Foundry', email: 'aisha@civicfoundry.example', category: 'Partner', importance: 3, health: 78,
      summary: 'Aisha is a director at Civic Foundry. You sent her the workshop outline and are waiting for her edits.',
      reasons: ['Waiting on her edits to the outline (Dec 15).'],
      nextStep: 'Wait for her edits',
      draft: { subject: 'Workshop outline', why: 'A gentle nudge if her edits do not arrive by Friday.', body: 'Hi Aisha, just checking whether you had a chance to look at the outline. No rush, Friday is fine.\n\nAlex' },
      messages: [
        { date: d(Y, 12, 10), dir: 'in', subject: 'Workshop outline', category: 'fyi', done: 1, oneLine: 'She asked to see the outline before adding her part.', body: 'Hi Alex, could you share the outline? I will add our section once I see it.\n\nAisha' },
        { date: d(Y, 12, 15), dir: 'out', subject: 'Re: Workshop outline', category: 'wait', oneLine: 'You sent the outline and asked for her edits.', body: 'Hi Aisha, the outline is attached. Could you add your edits by Friday?\n\nAlex' },
      ],
    },
    {
      name: 'Jonas Weber', title: 'Photographer', org: '', email: 'jonas@weber.example', category: 'Vendor', importance: 2, health: 82,
      summary: 'Jonas is a photographer who shot your team portraits. The session is booked and confirmed.',
      reasons: ['Session confirmed.'],
      nextStep: 'Nothing needed',
      draft: { subject: 'Portrait session', why: 'A thank-you after the session.', body: 'Hi Jonas, thanks for confirming. See you on the day.\n\nAlex' },
      messages: [
        { date: d(Y, 12, 14), dir: 'in', subject: 'Portrait session', category: 'fyi', done: 1, oneLine: 'He confirmed the portrait session.', body: 'All booked for the 9th.\n\nJonas' },
      ],
    },
    {
      name: 'Grace Lin', title: 'Editor', org: 'Fieldnote Press', email: 'grace@fieldnote.example', category: 'Peer', importance: 2, health: 84,
      summary: 'Grace is an editor at Fieldnote Press and a friendly professional contact. She sent her latest issue.',
      reasons: ['Friendly occasional contact.'],
      nextStep: 'Nothing needed',
      draft: { subject: 'Loved the issue', why: 'A friendly reply keeps the connection warm.', body: 'Hi Grace, loved the latest issue, especially the piece on small teams. Coffee in the new year?\n\nAlex' },
      messages: [
        { date: d(Y, 12, 11), dir: 'in', subject: 'Our latest issue', category: 'fyi', done: 1, oneLine: 'She shared the latest issue.', body: 'Thought you might enjoy this one.\n\nGrace' },
      ],
    },
  ];
  return { people, settings: me };
}
