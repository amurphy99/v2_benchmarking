## Data Storage

The system stores three kinds of study data:

- **Conversation transcripts:** the text of what the participant and the avatar said (with the time each word was spoken), kept in a database on our server.
- **Audio recordings:** recordings of the participant's speech, saved to Google Cloud Storage when each conversation ends. Recording can be switched off, for example if a site records sessions with its own equipment. The audio is then discarded when the conversation ends.
- **Questionnaire responses** (planned, not yet built): to be kept in the same database as the transcripts.

## Option: European Hosting for the German and Greek Phase

This is an option we can offer; it is not how the system runs today.

For the German and Greek data collection, we could run a separate copy of the system in Google Cloud's European locations, so that participants' audio and the stored study data stay in Europe:

- **Server and database** (transcripts and questionnaire responses): a virtual machine in one of Google Cloud's European regions, such as Frankfurt.
- **Audio recordings:** Google Cloud Storage, in its EU location.
- **Speech-to-text and text-to-speech:** Google's European service locations, which keep the data within Europe. Before the European phase starts, we would confirm that the German and Greek speech models work there.

The language model would stay at Indiana University, so the conversation text would still be sent to the US. This keeps the avatar on the same model in all three languages, which the comparison across languages depends on.

For the joint analysis, we would download the study data from this server.
