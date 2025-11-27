// State management
let state = {
  selectedFile: null,
  transcriptionText: '',
  originalTranscriptionText: '', // Store original before fixing
  speakerNames: {},
  originalDetectedNames: {}, // Map speakerId -> array of originally detected names
  isProcessing: false,
  progressStartTime: null,
  lastProgress: 0,
  activeInputs: new Set(), // Track which inputs are currently being edited
  downloadedModels: new Map(), // Track which models are downloaded: Map<"whisper:base" | "faster-whisper:base", true>
  modelDownloadInterval: null // Interval for animating download progress
};

// DOM Elements
const elements = {
  browseBtn: document.getElementById('browseBtn'),
  browseBtnText: document.getElementById('browseBtnText'),
  uploadArea: document.getElementById('uploadArea'),
  uploadIcon: document.getElementById('uploadIcon'),
  uploadTitle: document.getElementById('uploadTitle'),
  uploadSubtitle: document.getElementById('uploadSubtitle'),
  selectedFile: document.getElementById('selectedFile'),
  transcribeBtn: document.getElementById('transcribeBtn'),
  transcribeBtnText: document.getElementById('transcribeBtnText'),
  transcriptionText: document.getElementById('transcriptionText'),
  transcriptionArea: document.getElementById('transcriptionArea'),
  progressOverlay: document.getElementById('progressOverlay'),
  progressBar: document.getElementById('progressBar'),
  progressPercent: document.getElementById('progressPercent'),
  progressETA: document.getElementById('progressETA'),
  progressStatus: document.getElementById('progressStatus'),
  stopTranscriptionBtn: document.getElementById('stopTranscriptionBtn'),
  languageSelect: document.getElementById('languageSelect'),
  modelSelect: document.getElementById('modelSelect'),
  diarizationSelect: document.getElementById('diarizationSelect'),
  speakerCount: document.getElementById('speakerCount'),
  speakerIncrement: document.getElementById('speakerIncrement'),
  speakerDecrement: document.getElementById('speakerDecrement'),
  deviceSelect: document.getElementById('deviceSelect'),
  fastMode: document.getElementById('fastMode'),
  chunkDuration: document.getElementById('chunkDuration'),
  speakerNamesContainer: document.getElementById('speakerNamesContainer'),
  includeTimestamps: document.getElementById('includeTimestamps'),
  copyBtn: document.getElementById('copyBtn'),
  downloadBtn: document.getElementById('downloadBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  whisperModelsList: document.getElementById('whisperModelsList'),
  fasterWhisperModelsList: document.getElementById('fasterWhisperModelsList'),
  diarizationInfo: document.getElementById('diarizationInfo'),
  pythonVersion: document.getElementById('pythonVersion'),
  whisperCacheDir: document.getElementById('whisperCacheDir'),
  hfCacheDir: document.getElementById('hfCacheDir'),
  refreshModelsBtn: document.getElementById('refreshModelsBtn'),
  clearWhisperCacheBtn: document.getElementById('clearWhisperCacheBtn'),
  clearHFCacheBtn: document.getElementById('clearHFCacheBtn'),
  clearAllCacheBtn: document.getElementById('clearAllCacheBtn'),
  hfTokenInput: document.getElementById('hfTokenInput'),
  hfTokenStatus: document.getElementById('hfTokenStatus'),
  saveHFTokenBtn: document.getElementById('saveHFTokenBtn'),
  hfTokenHelpBtn: document.getElementById('hfTokenHelpBtn'),
  hfTokenHelp: document.getElementById('hfTokenHelp'),
  transcriptionMode: document.getElementById('transcriptionMode'),
  outputMode: document.getElementById('outputMode'),
  fasterWhisperNote: document.getElementById('fasterWhisperNote'),
  gcCredentialsFile: document.getElementById('gcCredentialsFile'),
  gcCredentialsPath: document.getElementById('gcCredentialsPath'),
  selectGCCredentialsBtn: document.getElementById('selectGCCredentialsBtn'),
  gcCredentialsStatus: document.getElementById('gcCredentialsStatus'),
  gcCredentialsHelpBtn: document.getElementById('gcCredentialsHelpBtn'),
  gcCredentialsHelp: document.getElementById('gcCredentialsHelp')
};

// Update upload UI based on file selection state
function updateUploadUI(fileName = null) {
  if (fileName) {
    // File selected state
    elements.uploadArea.classList.remove('border-dashed', 'border-gray-300', 'dark:border-[#3b4354]');
    elements.uploadArea.classList.add('border-solid', 'border-primary', 'bg-primary/5');
    
    elements.uploadIcon.classList.remove('bg-primary/10', 'text-primary');
    elements.uploadIcon.classList.add('bg-green-500/10', 'text-green-500');
    elements.uploadIcon.innerHTML = '<span class="material-symbols-outlined" style="font-size: 28px;">check_circle</span>';
    
    elements.uploadTitle.textContent = 'File Selected';
    elements.uploadTitle.classList.remove('text-gray-900', 'dark:text-white');
    elements.uploadTitle.classList.add('text-green-600', 'dark:text-green-400');
    
    elements.uploadSubtitle.textContent = fileName;
    elements.uploadSubtitle.classList.remove('text-gray-500', 'dark:text-gray-400');
    elements.uploadSubtitle.classList.add('text-gray-700', 'dark:text-gray-300', 'font-medium');
    
    elements.selectedFile.classList.add('hidden');
    
    elements.browseBtnText.textContent = 'Change file';
    elements.browseBtn.classList.remove('bg-gray-200', 'dark:bg-[#282e39]', 'text-gray-800', 'dark:text-white');
    elements.browseBtn.classList.add('bg-primary/10', 'dark:bg-primary/20', 'text-primary');
  } else {
    // Default state
    elements.uploadArea.classList.remove('border-solid', 'border-primary', 'bg-primary/5');
    elements.uploadArea.classList.add('border-dashed', 'border-gray-300', 'dark:border-[#3b4354]');
    
    elements.uploadIcon.classList.remove('bg-green-500/10', 'text-green-500');
    elements.uploadIcon.classList.add('bg-primary/10', 'text-primary');
    elements.uploadIcon.innerHTML = '<span class="material-symbols-outlined" style="font-size: 28px;">upload_file</span>';
    
    elements.uploadTitle.textContent = 'Upload File';
    elements.uploadTitle.classList.remove('text-green-600', 'dark:text-green-400');
    elements.uploadTitle.classList.add('text-gray-900', 'dark:text-white');
    
    elements.uploadSubtitle.textContent = 'Drag & drop audio/video or document (MP4, DOCX, TXT)';
    elements.uploadSubtitle.classList.remove('text-gray-700', 'dark:text-gray-300', 'font-medium');
    elements.uploadSubtitle.classList.add('text-gray-500', 'dark:text-gray-400');
    
    elements.selectedFile.textContent = '';
    elements.selectedFile.classList.add('hidden');
    
    elements.browseBtnText.textContent = 'Browse files';
    elements.browseBtn.classList.remove('bg-primary/10', 'dark:bg-primary/20', 'text-primary');
    elements.browseBtn.classList.add('bg-gray-200', 'dark:bg-[#282e39]', 'text-gray-800', 'dark:text-white');
  }
}

// Initialize speaker name inputs
function updateSpeakerNameInputs() {
  const count = parseInt(elements.speakerCount.value) || 2;
  elements.speakerNamesContainer.innerHTML = '';
  
  for (let i = 0; i < count; i++) {
    const speakerId = `SPEAKER_${String(i).padStart(2, '0')}`;
    const label = document.createElement('label');
    label.className = 'flex items-center gap-2';
    
    const span = document.createElement('span');
    span.className = 'text-gray-600 dark:text-gray-400 text-xs font-medium w-18 text-right shrink-0';
    span.textContent = speakerId;
    
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input flex w-full min-w-0 flex-1 resize-none overflow-hidden rounded-lg text-gray-900 dark:text-white focus:outline-0 focus:ring-2 focus:ring-primary/50 border border-gray-300 dark:border-[#3b4354] bg-white dark:bg-[#1c1f27] focus:border-primary h-8 placeholder:text-gray-400 dark:placeholder:text-[#9da6b9] px-2 py-1 text-xs font-normal leading-normal';
    input.placeholder = 'Enter name';
    // Set value - use custom name if available and different from speaker ID
    // This will show detected names in the input fields
    // Always use the current value from state, even if it's the speaker ID
    const currentValue = state.speakerNames[speakerId];
    if (currentValue && currentValue !== speakerId) {
      input.value = currentValue;
    } else {
      // If no custom name or it's the default speaker ID, show empty
      input.value = '';
    }
    input.dataset.speakerId = speakerId;
    
    input.addEventListener('focus', (e) => {
      // Mark this input as active when user focuses on it
      const speakerId = e.target.dataset.speakerId;
      state.activeInputs.add(speakerId);
    });
    
    input.addEventListener('input', (e) => {
      const speakerId = e.target.dataset.speakerId;
      const newValue = e.target.value; // Don't trim while typing - preserve what user is typing
      // Save the raw value immediately - this allows user to type freely
      // Always save what the user is typing, don't reset to speaker ID while typing
      state.speakerNames[speakerId] = newValue;
      // Update transcription display with current input value
      updateTranscriptionDisplay();
    });
    
    // Also handle blur event to trim and finalize the value
    input.addEventListener('blur', (e) => {
      const speakerId = e.target.dataset.speakerId;
      const trimmedValue = e.target.value.trim();
      // Remove from active inputs
      state.activeInputs.delete(speakerId);
      // Trim and save the final value
      if (trimmedValue.length > 0) {
        state.speakerNames[speakerId] = trimmedValue;
        // Update the input to show trimmed value
        e.target.value = trimmedValue;
      } else {
        state.speakerNames[speakerId] = speakerId;
        e.target.value = '';
      }
      // Update display to reflect any changes
      updateTranscriptionDisplay();
    });
    
    label.appendChild(span);
    label.appendChild(input);
    elements.speakerNamesContainer.appendChild(label);
  }
}

// Normalize timestamp to standard format (M:SS or H:MM:SS)
function normalizeTimestamp(timestampStr) {
  // Remove brackets if present
  let clean = timestampStr.replace(/[\[\]]/g, '');
  
  // Try various timestamp formats
  // Format: HH:MM:SS or H:MM:SS or MM:SS or M:SS
  const patterns = [
    /^(\d{1,2}):(\d{2}):(\d{2})$/,  // H:MM:SS or HH:MM:SS
    /^(\d{1,2}):(\d{1,2})$/,         // M:SS or MM:SS
  ];
  
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match) {
      if (match[3] !== undefined) {
        // Has hours
        const hours = parseInt(match[1]);
        const minutes = parseInt(match[2]);
        const seconds = parseInt(match[3]);
        if (hours > 0) {
          return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        } else {
          return `${minutes}:${String(seconds).padStart(2, '0')}`;
        }
      } else {
        // Only minutes and seconds
        const minutes = parseInt(match[1]);
        const seconds = parseInt(match[2]);
        return `${minutes}:${String(seconds).padStart(2, '0')}`;
      }
    }
  }
  
  return clean; // Return as-is if can't parse
}

// Detect and extract timestamp from a line
function extractTimestamp(line) {
  // Try various timestamp patterns
  const patterns = [
    /\[(\d{1,2}):(\d{2}):(\d{2})\]/g,      // [00:00:03] or [0:00:03]
    /\[(\d{1,2}):(\d{1,2})\]/g,            // [0:03] or [00:03]
    /^(\d{1,2}):(\d{2}):(\d{2})\s+/g,      // 00:00:03 or 0:00:03 at start
    /^(\d{1,2}):(\d{1,2})\s+/g,            // 0:03 or 00:03 at start
    /(\d{1,2}):(\d{2}):(\d{2})/g,          // 00:00:03 anywhere
    /(\d{1,2}):(\d{1,2})/g,                // 0:03 anywhere (be careful with this)
  ];
  
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) {
      // Get the first match
      const timestampMatch = match[0];
      // Verify it's actually a timestamp (not part of a word or number)
      const before = line.substring(0, line.indexOf(timestampMatch));
      const after = line.substring(line.indexOf(timestampMatch) + timestampMatch.length);
      const beforeChar = before.slice(-1);
      const afterChar = after[0];
      
      // Timestamp should be preceded by space, start of line, or bracket, and followed by space or end
      if ((!beforeChar || beforeChar.match(/[\s\[\]]/)) && 
          (!afterChar || afterChar.match(/[\s\]]/))) {
        return normalizeTimestamp(timestampMatch);
      }
    }
  }
  
  return null;
}

// Update transcription display with speaker name replacements and timestamp toggle
function updateTranscriptionDisplay() {
  let text = state.transcriptionText;
  
  // Ensure we don't have any metadata lines (they should already be removed, but double-check)
  const lines = text.split('\n');
  const cleanedLines = [];
  const titlePatterns = [
    /^Meeting with/i,
    /^.*Recording$/i,
    /^(November|December|January|February|March|April|May|June|July|August|September|October)/i,
    /^\d+m \d+s$/i,
    /^.*started transcription/i,
    /^.*-.*-.*Meeting Recording/i,
    /^.*stopped transcription/i,
    /^.*stopped the transcription/i
  ];
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      // Keep empty lines but skip multiple consecutive ones
      if (cleanedLines.length === 0 || cleanedLines[cleanedLines.length - 1] !== '') {
        cleanedLines.push('');
      }
      continue;
    }
    
    let isTitle = false;
    for (const pattern of titlePatterns) {
      if (pattern.test(trimmed)) {
        isTitle = true;
        break;
      }
    }
    if (!isTitle) {
      cleanedLines.push(line);
    }
  }
  
  text = cleanedLines.join('\n');
  
  // Replace speaker IDs with custom names
  Object.keys(state.speakerNames).forEach(speakerId => {
    const customName = state.speakerNames[speakerId];
    if (customName && customName !== speakerId) {
      // Replace SPEAKER_XX IDs with the custom name
      const speakerIdRegex = new RegExp(speakerId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      text = text.replace(speakerIdRegex, customName);
    }
  });
  
  // Replace old names with current custom names in speaker positions
  // This handles cases where the document has actual names like "ERDEM VEZİROĞLU" 
  // and the user changes them in the input fields
  // We replace ALL original detected names with the current custom name
  
  // Build a map of original names -> current custom name for each speaker
  const nameReplacements = new Map();
  Object.keys(state.speakerNames).forEach(speakerId => {
    const customName = state.speakerNames[speakerId];
    if (customName && customName !== speakerId) {
      // Get all original detected names for this speaker
      const originalNames = state.originalDetectedNames[speakerId] || [];
      // Replace each original name with the current custom name
      originalNames.forEach(originalName => {
        if (originalName && originalName.toLowerCase() !== customName.toLowerCase()) {
          // Map both lowercase and original case versions
          nameReplacements.set(originalName.toLowerCase(), customName);
          nameReplacements.set(originalName, customName);
        }
      });
    }
  });
  
  // Reuse the lines array from above (already split at line 210)
  const updatedLines = lines.map(line => {
    const trimmedLine = line.trim();
    if (!trimmedLine) return line;
    
    let updatedLine = line;
    
    // Pattern 1: Bold name format "**NAME**" (common in formatted transcripts)
    const boldNameMatch = trimmedLine.match(/^\*\*([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\*\*/);
    if (boldNameMatch) {
      const foundName = boldNameMatch[1].trim();
      // Check if this name should be replaced
      if (nameReplacements.has(foundName.toLowerCase()) || nameReplacements.has(foundName)) {
        const customName = nameReplacements.get(foundName.toLowerCase()) || nameReplacements.get(foundName);
        updatedLine = updatedLine.replace(foundName, customName);
      }
    }
    
    // Pattern 2: "timestamp NAME" format (e.g., "0:03 ERDEM VEZİROĞLU")
    const timestampNameMatch = trimmedLine.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)(?:\s|$)/);
    if (timestampNameMatch) {
      const foundName = timestampNameMatch[2].trim();
      // Check if this name should be replaced
      if (nameReplacements.has(foundName.toLowerCase()) || nameReplacements.has(foundName)) {
        const customName = nameReplacements.get(foundName.toLowerCase()) || nameReplacements.get(foundName);
        updatedLine = updatedLine.replace(foundName, customName);
      }
    }
    
    // Pattern 3: "NAME timestamp" format (e.g., "ERDEM VEZİROĞLU 0:03")
    const nameTimestampMatch = trimmedLine.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)(\s+\d{1,2}:\d{2}(?::\d{2})?)(?:\s|$)/);
    if (nameTimestampMatch) {
      const foundName = nameTimestampMatch[1].trim();
      const timestampPart = nameTimestampMatch[2];
      // Check if this name should be replaced
      if (nameReplacements.has(foundName.toLowerCase()) || nameReplacements.has(foundName)) {
        const customName = nameReplacements.get(foundName.toLowerCase()) || nameReplacements.get(foundName);
        updatedLine = customName + timestampPart + updatedLine.substring(nameTimestampMatch[0].length);
      }
    }
    
    // Pattern 4: Just "NAME" at start of line (speaker name only, no timestamp)
    if (trimmedLine.length < 50 && trimmedLine.match(/^[A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?$/)) {
      const foundName = trimmedLine;
      // Check if this name should be replaced
      if (nameReplacements.has(foundName.toLowerCase()) || nameReplacements.has(foundName)) {
        const customName = nameReplacements.get(foundName.toLowerCase()) || nameReplacements.get(foundName);
        updatedLine = updatedLine.replace(foundName, customName);
      }
    }
    
    // Also do a general replacement for any remaining occurrences (case-insensitive)
    nameReplacements.forEach((customName, originalNameKey) => {
      // Only process lowercase keys to avoid double replacement
      if (originalNameKey === originalNameKey.toLowerCase()) {
        const originalNameRegex = new RegExp(`\\b${originalNameKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        if (originalNameRegex.test(updatedLine)) {
          updatedLine = updatedLine.replace(originalNameRegex, customName);
        }
      }
    });
    
    return updatedLine;
  });
  
  text = updatedLines.join('\n');
  
  // Remove "stopped transcription" lines at the end
  // This handles lines like "ERDEM VEZİROĞLU stopped transcription"
  const linesForCleaning = text.split('\n');
  const cleanedEndLines = [];
  
  // Remove lines that contain "stopped transcription" (check from end, remove trailing ones)
  let foundStoppedTranscription = false;
  for (let i = linesForCleaning.length - 1; i >= 0; i--) {
    const line = linesForCleaning[i];
    const trimmed = line.trim();
    
    // Check if this line contains "stopped transcription"
    if (trimmed.match(/.*stopped transcription/i) || trimmed.match(/.*stopped the transcription/i)) {
      foundStoppedTranscription = true;
      continue; // Skip this line
    }
    
    // If we found stopped transcription and this is an empty line, skip it too
    if (foundStoppedTranscription && trimmed.length === 0) {
      continue;
    }
    
    // If we found stopped transcription and hit content, stop removing
    if (foundStoppedTranscription && trimmed.length > 0) {
      foundStoppedTranscription = false;
    }
    
    // Add line if we're not in removal mode
    if (!foundStoppedTranscription) {
      cleanedEndLines.unshift(line);
    }
  }
  
  text = cleanedEndLines.join('\n').trim();
  
  // Remove timestamps if option is unchecked
  if (!elements.includeTimestamps.checked) {
    // Remove timestamps in format: "0:03 SPEAKER_NAME" or "0:03 Name" (timestamp before name)
    // Pattern: timestamp at start of line followed by space and speaker name
    text = text.replace(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)$/gm, '$2');
    // Also handle format: "NAME 0:03" (timestamp after name) - remove timestamp, keep name
    text = text.replace(/^([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)\s+(\d{1,2}:\d{2}(?::\d{2})?)(?:\s|$)/gm, '$1');
    // Remove timestamps in brackets format: "[00:00:03] SPEAKER_XX:" or "[00:00:03] Name"
    text = text.replace(/\[[\d:]+\]\s*/g, '');
    // Remove any remaining standalone timestamps at start of lines
    text = text.replace(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+/gm, '');
  }
  
  // Format display: Combine speaker names with their text on the same line
  // Format: "SpeakerName: text content" instead of "SpeakerName\nText content"
  const displayLines = text.split('\n');
  const formattedLines = [];
  
  // Build a set of all current speaker names for quick lookup (case-insensitive)
  const speakerNamesMap = new Map(); // lowercase -> original name
  Object.values(state.speakerNames).forEach(name => {
    if (name && !name.match(/^SPEAKER_\d+$/)) {
      speakerNamesMap.set(name.toLowerCase(), name);
      speakerNamesMap.set(name, name); // Also add original case
    }
  });
  
  for (let i = 0; i < displayLines.length; i++) {
    const line = displayLines[i];
    const trimmed = line.trim();
    
    if (!trimmed) {
      formattedLines.push('');
      continue;
    }
    
    // Check if this is a speaker name (bold format **NAME**)
    const boldMatch = trimmed.match(/^\*\*(.+?)\*\*/);
    if (boldMatch) {
      const speakerName = boldMatch[1].trim();
      // Check if next line has content to combine
      if (i + 1 < displayLines.length && displayLines[i + 1].trim()) {
        const nextLine = displayLines[i + 1].trim();
        // Combine: "SpeakerName: content"
        formattedLines.push(`**${speakerName}:** ${nextLine}`);
        i++; // Skip the next line since we've combined it
      } else {
        // Speaker name alone
        formattedLines.push(`**${speakerName}**`);
      }
    } else {
      // Check if this looks like a standalone speaker name
      // First check if it matches a known speaker name (case-insensitive)
      let isPotentialSpeaker = false;
      let matchedSpeakerName = null;
      
      // Check against all known speaker names (case-insensitive)
      const trimmedLower = trimmed.toLowerCase();
      if (speakerNamesMap.has(trimmedLower) || speakerNamesMap.has(trimmed)) {
        matchedSpeakerName = speakerNamesMap.get(trimmedLower) || speakerNamesMap.get(trimmed) || trimmed;
        isPotentialSpeaker = true;
      }
      
      // Also check if it looks like a speaker name pattern (capitalized words, reasonable length)
      // Pattern: starts with capital letter, can have multiple words (like "ERDEM VEZİROĞLU")
      if (!isPotentialSpeaker) {
        // Allow all caps, mixed case, or title case - just needs to start with capital
        const namePattern = /^[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+)*$/;
        if (trimmed.length < 100 && namePattern.test(trimmed)) {
          // Check if it's in a speaker position (preceded by empty line, followed by content)
          if ((i === 0 || displayLines[i-1].trim() === '') &&
              i + 1 < displayLines.length && displayLines[i + 1].trim()) {
            isPotentialSpeaker = true;
            matchedSpeakerName = trimmed;
          }
        }
      } else {
        // Additional check: must be preceded by empty line and followed by content
        isPotentialSpeaker = isPotentialSpeaker &&
          (i === 0 || displayLines[i-1].trim() === '') &&
          i + 1 < displayLines.length && displayLines[i + 1].trim();
      }
      
      if (isPotentialSpeaker) {
        const speakerName = matchedSpeakerName || trimmed;
        const nextLine = displayLines[i + 1].trim();
        // Combine: "SpeakerName: content"
        formattedLines.push(`**${speakerName}:** ${nextLine}`);
        i++; // Skip the next line since we've combined it
      } else {
        // Regular content line
        formattedLines.push(line);
      }
    }
  }
  
  text = formattedLines.join('\n');
  
  // Convert markdown bold (**text**) to HTML for display
  // Since we're using textContent, we'll keep it simple - just remove the markdown markers
  // The bold formatting will be handled by CSS or we can use innerHTML if needed
  // For now, let's use innerHTML to support bold formatting
  const htmlText = text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
  
  elements.transcriptionText.innerHTML = htmlText;
  
  // Update layout: if there's content, remove center alignment; if empty, center it
  if (text.trim().length > 0 && !text.includes('Transcription will appear here') && !text.includes('Ready to transcribe')) {
    elements.transcriptionArea.classList.remove('items-center', 'justify-center');
    elements.transcriptionText.className = 'text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed font-mono text-xs';
  } else {
    elements.transcriptionArea.classList.add('items-center', 'justify-center');
    elements.transcriptionText.className = 'text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed font-mono text-sm text-center w-full';
  }
}

// Handle file selection - detects file type and routes accordingly
async function handleFileSelection(filePath) {
  if (!filePath) return;
  
    const fileName = filePath.split(/[/\\]/).pop();
  const fileExtension = fileName.split('.').pop()?.toLowerCase();
  
  // Check if it's a document file
  if (fileExtension === 'docx' || fileExtension === 'txt') {
    // Handle document import
    try {
      console.log('Reading document:', filePath);
      const result = await window.electronAPI.readDocument(filePath);
      console.log('Read result:', result);
      if (result.success) {
        // Store original content before fixing
        state.originalTranscriptionText = result.content;
        state.transcriptionText = result.content;
        
        // Update UI to show document is loaded
        updateUploadUI(fileName);
        
        // Extract speaker IDs from transcription and initialize
        const speakerRegex = /(SPEAKER_\d+)/g;
        const matches = state.transcriptionText.match(speakerRegex);
        if (matches) {
          const uniqueSpeakers = [...new Set(matches)].sort();
          uniqueSpeakers.forEach(speakerId => {
            if (!state.speakerNames[speakerId]) {
              state.speakerNames[speakerId] = speakerId;
            }
          });
          // Update speaker count
          if (uniqueSpeakers.length > parseInt(elements.speakerCount.value)) {
            elements.speakerCount.value = uniqueSpeakers.length;
          }
        }
        
        // Auto-detect speaker names from document content (this will fill state.speakerNames)
        autoDetectSpeakerNames(result.content);
        
        // Ensure speaker count is updated before creating inputs
        const detectedSpeakerIds = Object.keys(state.speakerNames).filter(id => 
          state.speakerNames[id] !== id && state.speakerNames[id].length > 0
        );
        if (detectedSpeakerIds.length > parseInt(elements.speakerCount.value)) {
          elements.speakerCount.value = detectedSpeakerIds.length;
        }
        
        // Fix document formatting
        fixDocument();
        
        // Update speaker name inputs after a short delay to ensure DOM is ready
        updateSpeakerNameInputs();
        
        // Force fill inputs with detected names after inputs are created
        // Use requestAnimationFrame and setTimeout to ensure DOM is ready
        // Only fill if input is empty or still has default value, and user is not actively typing
        requestAnimationFrame(() => {
          setTimeout(() => {
            const inputs = elements.speakerNamesContainer.querySelectorAll('input');
            inputs.forEach(input => {
              const speakerId = input.dataset.speakerId;
              // Don't update if user is actively editing this input
              if (state.activeInputs && state.activeInputs.has(speakerId)) {
                return;
              }
              const detectedName = state.speakerNames[speakerId];
              // Only set value if input is empty or still has the speaker ID as value
              // Don't overwrite if user has already typed something
              if (detectedName && detectedName !== speakerId && detectedName.trim().length > 0) {
                const currentInputValue = input.value.trim();
                if (!currentInputValue || currentInputValue === speakerId) {
                  input.value = detectedName;
                  // Trigger input event to sync state
                  input.dispatchEvent(new Event('input', { bubbles: true }));
                }
              }
            });
          }, 50);
        });
        
        // Double-check after a longer delay to catch any missed updates
        // But only if inputs are still empty/default and user is not actively typing
        setTimeout(() => {
          const inputs = elements.speakerNamesContainer.querySelectorAll('input');
          inputs.forEach(input => {
            const speakerId = input.dataset.speakerId;
            // Don't update if user is actively editing this input
            if (state.activeInputs && state.activeInputs.has(speakerId)) {
              return;
            }
            const detectedName = state.speakerNames[speakerId];
            if (detectedName && detectedName !== speakerId && detectedName.trim().length > 0) {
              const currentInputValue = input.value.trim();
              // Only update if input is empty or still has default value
              if (!currentInputValue || currentInputValue === speakerId) {
                input.value = detectedName;
              }
            }
          });
        }, 500);
        
        // Enable copy and download buttons
        elements.copyBtn.disabled = false;
        elements.downloadBtn.disabled = false;
        
        // Disable transcribe button for documents
        elements.transcribeBtn.disabled = true;
      } else {
        alert('Error reading document: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error importing document:', error);
      alert('Error importing document: ' + error.message);
    }
  } else {
    // Handle video/audio file
    state.selectedFile = filePath;
    elements.transcribeBtn.disabled = false;
    // Update transcription area to show centered message
    elements.transcriptionArea.classList.add('items-center', 'justify-center');
    elements.transcriptionText.textContent = 'Ready to transcribe. Click the Transcribe button to start.';
    elements.transcriptionText.className = 'text-gray-900 dark:text-white whitespace-pre-wrap leading-relaxed text-2xl font-bold text-center w-full';
    updateUploadUI(fileName);
  }
}

// File selection
elements.browseBtn.addEventListener('click', async () => {
  const filePath = await window.electronAPI.selectFile();
  await handleFileSelection(filePath);
});

// Drag and drop
elements.uploadArea.addEventListener('dragover', (e) => {
  e.preventDefault();
  elements.uploadArea.classList.add('border-primary', 'bg-primary/5');
});

elements.uploadArea.addEventListener('dragleave', () => {
  elements.uploadArea.classList.remove('border-primary', 'bg-primary/5');
});

elements.uploadArea.addEventListener('drop', async (e) => {
  e.preventDefault();
  elements.uploadArea.classList.remove('border-primary', 'bg-primary/5');
  
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    // In Electron, we need to use the file path from the dialog
    // For drag & drop, we'll trigger the file dialog
    const filePath = await window.electronAPI.selectFile();
    await handleFileSelection(filePath);
  }
});

// Speaker count controls
elements.speakerIncrement.addEventListener('click', () => {
  const current = parseInt(elements.speakerCount.value) || 2;
  if (current < 10) {
    elements.speakerCount.value = current + 1;
    updateSpeakerNameInputs();
  }
});

elements.speakerDecrement.addEventListener('click', () => {
  const current = parseInt(elements.speakerCount.value) || 2;
  if (current > 1) {
    elements.speakerCount.value = current - 1;
    updateSpeakerNameInputs();
  }
});

elements.speakerCount.addEventListener('change', () => {
  const value = parseInt(elements.speakerCount.value) || 2;
  if (value < 1) elements.speakerCount.value = 1;
  if (value > 10) elements.speakerCount.value = 10;
  updateSpeakerNameInputs();
});

// Timestamp toggle
elements.includeTimestamps.addEventListener('change', () => {
  updateTranscriptionDisplay();
});

// Transcription
elements.transcribeBtn.addEventListener('click', async () => {
  if (!state.selectedFile || state.isProcessing) return;
  
  state.isProcessing = true;
  state.progressStartTime = Date.now();
  state.lastProgress = 0;
  elements.transcribeBtn.disabled = true;
  elements.transcribeBtnText.textContent = 'Processing...';
  elements.progressOverlay.classList.remove('hidden');
  elements.progressBar.style.width = '0%';
  elements.progressPercent.textContent = '0% complete';
  elements.progressETA.textContent = 'ETA: calculating...';
  if (elements.progressStatus) {
    elements.progressStatus.textContent = 'Initializing transcription...';
  }
  // Center the starting message
  elements.transcriptionArea.classList.add('items-center', 'justify-center');
  elements.transcriptionText.textContent = 'Starting transcription...';
  elements.transcriptionText.className = 'text-gray-900 dark:text-white whitespace-pre-wrap leading-relaxed text-2xl font-bold text-center w-full';
  
  // Get transcription mode: 'whisper', 'faster-whisper', or 'google-cloud'
  let transcriptionMode = elements.transcriptionMode ? elements.transcriptionMode.value : 'whisper';
  
  // Normalize old 'local' mode to 'whisper' for backward compatibility
  if (transcriptionMode === 'local') {
    transcriptionMode = 'whisper';
  }
  
  // Convert language code for Google Cloud (e.g., 'tr' -> 'tr-TR')
  let language = elements.languageSelect.value;
  if (transcriptionMode === 'google-cloud' && language !== 'auto') {
    // Google Cloud uses format like 'tr-TR', 'en-US', etc.
    const languageMap = {
      'tr': 'tr-TR',
      'en': 'en-US',
      'de': 'de-DE',
      'fr': 'fr-FR',
      'es': 'es-ES',
      'it': 'it-IT',
      'pt': 'pt-PT',
      'ru': 'ru-RU',
      'ja': 'ja-JP',
      'ko': 'ko-KR',
      'zh': 'zh-CN',
      'ar': 'ar-SA'
    };
    language = languageMap[language] || language;
  }
  
  // Get output mode, default to 'raw' if not available or if 'fluent' is selected (not yet implemented)
  let outputMode = 'raw';
  if (elements.outputMode) {
    const selectedMode = elements.outputMode.value;
    // Only use 'raw' for now, 'fluent' is not yet implemented
    outputMode = selectedMode === 'fluent' ? 'raw' : selectedMode;
  }
  
  const options = {
    videoPath: state.selectedFile,
    language: language,
    mode: transcriptionMode, // 'whisper', 'faster-whisper', or 'google-cloud'
    outputMode: outputMode, // 'raw' or 'fluent' (fluent not yet implemented)
    model: elements.modelSelect.value,
    device: elements.deviceSelect ? elements.deviceSelect.value : 'auto',
    local: elements.diarizationSelect.value === 'local',
    fast: elements.fastMode.checked,
    chunkDuration: elements.chunkDuration.value ? parseFloat(elements.chunkDuration.value) : null,
    speakerCount: elements.speakerCount ? parseInt(elements.speakerCount.value) : 2,
    computeType: elements.computeTypeSelect ? elements.computeTypeSelect.value : 'auto'
  };
  
  // Listen for progress updates - update progress bar and ETA
  window.electronAPI.onTranscriptionProgress((data) => {
    let progressData = null;
    
    // Try to parse as JSON first (structured progress)
    try {
      progressData = JSON.parse(data);
    } catch (e) {
      // Not JSON, treat as plain text (backward compatibility)
      progressData = { message: data };
    }
    
    // Handle structured JSON progress updates
    if (progressData.type === 'progress' && progressData.step) {
      const step = progressData.step;
      const status = progressData.status || progressData.message || '';
      const progress = progressData.progress || 0;
      
      // Update progress bar
      if (progress !== undefined && progress !== null) {
        state.lastProgress = progress;
        elements.progressBar.style.width = `${progress}%`;
        elements.progressPercent.textContent = `${progress}% complete`;
      }
      
      // Handle specific steps
      switch (step) {
        case 'downloading_model':
          // Model is downloading
          if (elements.progressStatus) {
            const modelSize = progressData.model_size || 'model';
            const modelType = progressData.model_type || 'model';
            const displayType = modelType === 'faster-whisper' ? 'Faster-Whisper' : 
                              modelType === 'whisper' ? 'Whisper' : 'model';
            elements.progressStatus.textContent = `Downloading ${displayType} ${modelSize} model...`;
          }
          // Show animated progress (10-30%)
          if (!state.modelDownloadInterval) {
            let progressValue = 10;
            let increasing = true;
            state.modelDownloadInterval = setInterval(() => {
              if (increasing) {
                progressValue += 2;
                if (progressValue >= 30) {
                  increasing = false;
                }
              } else {
                progressValue -= 2;
                if (progressValue <= 10) {
                  increasing = true;
                }
              }
              elements.progressBar.style.width = `${progressValue}%`;
              elements.progressPercent.textContent = 'Downloading...';
            }, 200);
          }
          return; // Don't process other updates while downloading
          
        case 'model_downloaded':
          // Model download completed
          if (state.modelDownloadInterval) {
            clearInterval(state.modelDownloadInterval);
            state.modelDownloadInterval = null;
          }
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status || 'Model loaded successfully';
          }
          // Mark model as downloaded (track by type:size)
          if (progressData.model_size && progressData.model_type) {
            const modelKey = `${progressData.model_type}:${progressData.model_size.toLowerCase()}`;
            state.downloadedModels.set(modelKey, true);
          }
          break;
          
        case 'loading_model':
          // Model is being loaded (already downloaded)
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          // Mark model as downloaded if we have the info
          if (progressData.model_size && progressData.model_type) {
            const modelKey = `${progressData.model_type}:${progressData.model_size.toLowerCase()}`;
            state.downloadedModels.set(modelKey, true);
          }
          break;
          
        case 'loading_video':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'extracting_audio':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'splitting_audio':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          if (progressData.num_chunks) {
            elements.progressStatus.textContent = `Splitting audio into ${progressData.num_chunks} chunks...`;
          }
          break;
          
        case 'transcribing_chunk':
          if (elements.progressStatus && progressData.chunk_num && progressData.total_chunks) {
            elements.progressStatus.textContent = `Transcribing chunk ${progressData.chunk_num}/${progressData.total_chunks}...`;
          }
          break;
          
        case 'transcribing_audio':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'identifying_speakers':
          if (elements.progressStatus) {
            if (progressData.chunk_num && progressData.total_chunks) {
              elements.progressStatus.textContent = `Identifying speakers in chunk ${progressData.chunk_num}/${progressData.total_chunks}...`;
            } else {
              elements.progressStatus.textContent = status;
            }
          }
          break;
          
        case 'combining_chunks':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'merging_segments':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'saving_files':
          if (elements.progressStatus) {
            const formats = progressData.formats || ['txt', 'docx'];
            elements.progressStatus.textContent = `Saving transcription files (${formats.join(', ').toUpperCase()})...`;
          }
          break;
          
        case 'cleaning_up':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          break;
          
        case 'completed':
          if (elements.progressStatus) {
            elements.progressStatus.textContent = status;
          }
          if (state.modelDownloadInterval) {
            clearInterval(state.modelDownloadInterval);
            state.modelDownloadInterval = null;
          }
          break;
          
        default:
          // Generic progress update
          if (elements.progressStatus && status) {
            elements.progressStatus.textContent = status;
          }
      }
      
      // Calculate ETA
      if (progress > 0 && progress < 100) {
        const elapsed = (Date.now() - state.progressStartTime) / 1000; // seconds
        if (elapsed > 0) {
          const rate = progress / elapsed; // percent per second
          const remaining = 100 - progress;
          const etaSeconds = remaining / rate;
          
          if (etaSeconds < 60) {
            elements.progressETA.textContent = `ETA: ${Math.ceil(etaSeconds)} seconds`;
          } else {
            const etaMinutes = Math.ceil(etaSeconds / 60);
            elements.progressETA.textContent = `ETA: ${etaMinutes} minute${etaMinutes > 1 ? 's' : ''}`;
          }
        }
      } else if (progress >= 100) {
        elements.progressETA.textContent = 'Completed!';
      }
      
      return; // Processed structured JSON, exit early
    }
    
    // Fallback: Handle plain text messages (backward compatibility)
    const textData = progressData.message || data;
    
    // Check for model downloading (legacy text format)
    const modelLoadingMatch = textData.match(/Loading\s+(Whisper|Faster-Whisper)\s+model\s+\(([^)]+)\)/i);
    if (modelLoadingMatch) {
      const modelTypeText = modelLoadingMatch[1].trim().toLowerCase();
      const modelSize = modelLoadingMatch[2].trim();
      // Determine model type from text
      const modelType = modelTypeText.includes('faster') ? 'faster-whisper' : 'whisper';
      const modelKey = `${modelType}:${modelSize.toLowerCase()}`;
      
      // Check if model is already downloaded (check by type:size key)
      const isDownloaded = state.downloadedModels.has(modelKey) ||
                          state.downloadedModels.has(`${modelType}:${modelSize}`) ||
                          (modelSize.toLowerCase() === 'large' && (
                            state.downloadedModels.has(`${modelType}:large-v2`) || 
                            state.downloadedModels.has(`${modelType}:large-v3`)
                          ));
      
      if (!isDownloaded) {
        // Model is downloading - show loading bar
        if (elements.progressStatus) {
          elements.progressStatus.textContent = `${modelSize} downloading...`;
        }
        // Show indeterminate progress (animate between 10-30%)
        if (!state.modelDownloadInterval) {
          let progressValue = 10;
          let increasing = true;
          state.modelDownloadInterval = setInterval(() => {
            if (increasing) {
              progressValue += 2;
              if (progressValue >= 30) {
                increasing = false;
              }
            } else {
              progressValue -= 2;
              if (progressValue <= 10) {
                increasing = true;
              }
            }
            elements.progressBar.style.width = `${progressValue}%`;
            elements.progressPercent.textContent = 'Downloading...';
          }, 200);
        }
        return; // Don't process other progress updates while downloading
      } else {
        // Model is already downloaded, just loading
        if (elements.progressStatus) {
          elements.progressStatus.textContent = `Loading ${modelSize} model...`;
        }
        if (state.lastProgress < 5) {
          elements.progressBar.style.width = '5%';
          elements.progressPercent.textContent = 'Loading model...';
        }
      }
    }
    
    // Clear download interval if we're past the loading stage
    if (state.modelDownloadInterval && 
        (textData.includes('Status:') || textData.includes('Processing') || textData.includes('Transcribing') || textData.match(/\d+%/))) {
      clearInterval(state.modelDownloadInterval);
      state.modelDownloadInterval = null;
    }
    
    // Extract status messages (e.g., "Status: Processing audio...")
    const statusMatch = textData.match(/Status:\s*(.+?)(?:\n|$)/i);
    if (statusMatch && elements.progressStatus) {
      const statusText = statusMatch[1].trim();
      // Don't override download status unless it's a different stage
      if (!statusText.toLowerCase().includes('loading') && !statusText.toLowerCase().includes('downloading')) {
        elements.progressStatus.textContent = statusText;
      }
    }
    
    // Extract elapsed time from status (e.g., "Status: Processing audio... (2m 30s elapsed)")
    const elapsedMatch = textData.match(/\((\d+)m\s*(\d+)s\s*elapsed\)/i);
    if (elapsedMatch && elements.progressETA) {
      const minutes = parseInt(elapsedMatch[1]);
      const seconds = parseInt(elapsedMatch[2]);
      elements.progressETA.textContent = `Elapsed: ${minutes}m ${seconds}s`;
    }
    
    // Extract percentage from progress data (e.g., "37%", "100%")
    const progressMatch = textData.match(/(\d+)%/);
    if (progressMatch) {
      const percent = parseInt(progressMatch[1]);
      state.lastProgress = percent;
      elements.progressBar.style.width = `${percent}%`;
      elements.progressPercent.textContent = `${percent}% complete`;
      
      // Calculate ETA only if we don't have elapsed time from status
      if (!elapsedMatch && percent > 0 && percent < 100) {
        const elapsed = (Date.now() - state.progressStartTime) / 1000; // seconds
        const rate = percent / elapsed; // percent per second
        const remaining = 100 - percent;
        const etaSeconds = remaining / rate;
        
        if (etaSeconds < 60) {
          elements.progressETA.textContent = `ETA: ${Math.ceil(etaSeconds)} seconds`;
        } else {
          const etaMinutes = Math.ceil(etaSeconds / 60);
          elements.progressETA.textContent = `ETA: ${etaMinutes} minute${etaMinutes > 1 ? 's' : ''}`;
        }
      } else if (percent >= 100) {
        elements.progressETA.textContent = 'Almost done...';
      }
      return;
    }
    
    // Handle chunk progress (e.g., "Processing chunk 1/3")
    if (textData.includes('chunk')) {
      const chunkMatch = textData.match(/chunk (\d+)\/(\d+)/);
      if (chunkMatch) {
        const current = parseInt(chunkMatch[1]);
        const total = parseInt(chunkMatch[2]);
        const percent = Math.round((current / total) * 100);
        state.lastProgress = percent;
        elements.progressBar.style.width = `${percent}%`;
        elements.progressPercent.textContent = `${percent}% complete`;
        
        // Calculate ETA for chunks
        if (current > 0 && current < total) {
          const elapsed = (Date.now() - state.progressStartTime) / 1000;
          const rate = current / elapsed;
          const remaining = total - current;
          const etaSeconds = remaining / rate;
          
          if (etaSeconds < 60) {
            elements.progressETA.textContent = `ETA: ${Math.ceil(etaSeconds)} seconds`;
          } else {
            const etaMinutes = Math.ceil(etaSeconds / 60);
            elements.progressETA.textContent = `ETA: ${etaMinutes} minute${etaMinutes > 1 ? 's' : ''}`;
          }
        }
      }
    }
    
    // Handle status messages for Google Cloud (even without percentage)
    if (textData.includes('Status:') || textData.includes('Uploading') || textData.includes('Processing') || textData.includes('Waiting')) {
      // Update status text if we have a status message
      if (statusMatch && elements.progressStatus) {
        // Status already updated above
      } else if (elements.progressStatus) {
        // Extract any meaningful status from the data
        if (textData.includes('Uploading')) {
          elements.progressStatus.textContent = 'Uploading audio to Google Cloud Storage...';
        } else if (textData.includes('Waiting for operation')) {
          elements.progressStatus.textContent = 'Waiting for Google Cloud to process audio...';
        } else if (textData.includes('Processing')) {
          elements.progressStatus.textContent = 'Processing transcription...';
        }
      }
      
      // Show indeterminate progress for long operations
      if (textData.includes('Waiting for operation') || textData.includes('Processing audio')) {
        // Keep progress bar at a reasonable level to show activity
        if (state.lastProgress < 50) {
          elements.progressBar.style.width = '50%';
          elements.progressPercent.textContent = 'Processing...';
        }
      }
    }
    
    // Handle initial stages (show minimal progress)
    if (textData.includes('Extracting audio') || textData.includes('SPEAKER DIARIZATION')) {
      if (state.lastProgress < 5) {
        elements.progressBar.style.width = '5%';
        elements.progressPercent.textContent = 'Initializing...';
      }
    }
  });
  
  try {
    const result = await window.electronAPI.transcribeVideo(options);
    
    if (result.success) {
      state.transcriptionText = result.transcriptionText || 'Transcription completed successfully!';
      
      // Extract speaker IDs from transcription
      const speakerRegex = /(SPEAKER_\d+)/g;
      const matches = state.transcriptionText.match(speakerRegex);
      if (matches) {
        const uniqueSpeakers = [...new Set(matches)];
        uniqueSpeakers.forEach(speakerId => {
          if (!state.speakerNames[speakerId]) {
            state.speakerNames[speakerId] = speakerId;
          }
        });
        updateSpeakerNameInputs();
      }
      
      // Show transcription result
      elements.progressBar.style.width = '100%';
      elements.progressPercent.textContent = '100% complete';
      elements.progressETA.textContent = 'Completed!';
      
      // Hide overlay after a brief moment
      setTimeout(() => {
        elements.progressOverlay.classList.add('hidden');
      updateTranscriptionDisplay();
      elements.copyBtn.disabled = false;
      elements.downloadBtn.disabled = false;
      }, 500);
    } else {
      throw new Error(result.error || 'Transcription failed');
    }
  } catch (error) {
    // Hide overlay and show error
    elements.progressOverlay.classList.add('hidden');
    // Center the error message
    elements.transcriptionArea.classList.add('items-center', 'justify-center');
    elements.transcriptionText.textContent = `Error: ${error.error || error.message || 'Unknown error occurred'}`;
    elements.transcriptionText.className = 'text-gray-900 dark:text-white whitespace-pre-wrap leading-relaxed text-2xl font-bold text-center w-full text-red-600 dark:text-red-400';
    console.error('Transcription error:', error);
  } finally {
    state.isProcessing = false;
    elements.transcribeBtn.disabled = false;
    elements.transcribeBtnText.textContent = 'Transcribe';
    
    // Clear download interval if still running
    if (state.modelDownloadInterval) {
      clearInterval(state.modelDownloadInterval);
      state.modelDownloadInterval = null;
    }
    
    window.electronAPI.removeTranscriptionProgressListener();
  }
});

// Stop transcription button
if (elements.stopTranscriptionBtn) {
  elements.stopTranscriptionBtn.addEventListener('click', async () => {
    if (!state.isProcessing) return;
    
    try {
      const result = await window.electronAPI.stopTranscription();
      if (result.success) {
        state.isProcessing = false;
        elements.transcribeBtn.disabled = false;
        elements.transcribeBtnText.textContent = 'Transcribe';
        elements.progressOverlay.classList.add('hidden');
        // Center the stopped message
        elements.transcriptionArea.classList.add('items-center', 'justify-center');
        elements.transcriptionText.textContent = 'Transcription stopped by user.';
        elements.transcriptionText.className = 'text-gray-900 dark:text-white whitespace-pre-wrap leading-relaxed text-2xl font-bold text-center w-full';
        
        // Reset progress
        elements.progressBar.style.width = '0%';
        elements.progressPercent.textContent = '0% complete';
        elements.progressETA.textContent = 'ETA: calculating...';
        
        // Remove progress listener
        window.electronAPI.removeTranscriptionProgressListener();
      } else {
        alert('Error stopping transcription: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error stopping transcription:', error);
      alert('Error stopping transcription: ' + error.message);
    }
  });
}

// Fix Document - Format transcription: timestamp speaker_name, then text
function fixDocument() {
  // Use original content if available, otherwise use current transcription text
  let text = state.originalTranscriptionText || state.transcriptionText;
  
  if (!text || text.trim().length === 0) {
    console.warn('No document content to fix.');
    return;
  }
  
  // Remove title/metadata lines (lines that look like titles, dates, durations, etc.)
  const lines = text.split('\n');
  const filteredLines = [];
  const titlePatterns = [
    /^Meeting with/i,
    /^.*Recording$/i,
    /^(November|December|January|February|March|April|May|June|July|August|September|October)/i,
    /^\d+m \d+s$/i,
    /^.*started transcription/i,
    /^.*-.*-.*Meeting Recording/i,
    /^.*stopped transcription/i,
    /^.*stopped the transcription/i
  ];
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      // Keep empty lines but skip multiple consecutive ones
      if (filteredLines.length === 0 || filteredLines[filteredLines.length - 1] !== '') {
        filteredLines.push('');
      }
      continue;
    }
    
    // Skip title/metadata lines
    let isTitle = false;
    for (const pattern of titlePatterns) {
      if (pattern.test(trimmed)) {
        isTitle = true;
        break;
      }
    }
    
    if (!isTitle) {
      filteredLines.push(trimmed);
    }
  }
  
  text = filteredLines.join('\n');
  
  // Split by lines and process
  const formattedLines = [];
  let currentSpeaker = null;
  let currentTimestamp = null;
  let currentText = [];
  let foundAnyMatch = false;
  
  // First pass: extract all speaker IDs and map them to custom names
  const speakerMap = {};
  const speakerRegex = /(SPEAKER_\d+)/g;
  let match;
  while ((match = speakerRegex.exec(text)) !== null) {
    const speakerId = match[1];
    if (!speakerMap[speakerId]) {
      // Check if we have a custom name
      const customName = state.speakerNames[speakerId];
      speakerMap[speakerId] = customName && customName !== speakerId ? customName : speakerId;
    }
  }
  
  // Process lines - detect timestamps in any format
  const processLines = text.split('\n');
  for (let i = 0; i < processLines.length; i++) {
    const line = processLines[i].trim();
    if (!line) {
      // Empty line - if we have accumulated text, add it
      if (currentSpeaker && currentTimestamp && currentText.length > 0) {
        formattedLines.push(currentText.join(' '));
        formattedLines.push('');
        currentText = [];
      }
      continue;
    }
    
    // Try multiple patterns to detect timestamps and speakers
    
    // Pattern 1: [00:00:00] SPEAKER_XX: text
    let match = line.match(/\[(\d{1,2}):(\d{2}):(\d{2})\]\s+(SPEAKER_\d+):\s*(.+)/);
    let timestamp = null;
    let speakerId = null;
    let content = '';
    
    if (match) {
      // Standard format with brackets before speaker
      timestamp = normalizeTimestamp(`[${match[1]}:${match[2]}:${match[3]}]`);
      speakerId = match[4].trim();
      content = match[5] ? match[5].trim() : '';
    } else {
      // Pattern 2: [MM:SS] SPEAKER_XX: text
      match = line.match(/\[(\d{1,2}):(\d{1,2})\]\s+(SPEAKER_\d+):\s*(.+)/);
      if (match) {
        timestamp = normalizeTimestamp(`[${match[1]}:${match[2]}]`);
        speakerId = match[3].trim();
        content = match[4] ? match[4].trim() : '';
      } else {
        // Pattern 3: NAME   timestamp content (timestamp AFTER name with multiple spaces)
        // This handles formats like "ERDEM VEZİROĞLU   0:03Peki sanırım...", "Erdem   0:03...", "ERDEM   0:03...", "ERDEM Veziroglu   0:03..."
        // Match: NAME (can be lowercase, uppercase, or mixed) followed by 2+ spaces, then timestamp, then optional content
        const nameTimestampMatch = line.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s{2,}(\d{1,2}:\d{1,2}(?::\d{2})?)(.*)$/);
        if (nameTimestampMatch) {
          const possibleName = nameTimestampMatch[1].trim();
          const timestampStr = nameTimestampMatch[2];
          const remainingContent = nameTimestampMatch[3] ? nameTimestampMatch[3].trim() : '';
          
          // Check if it's a valid name (1-3 words, reasonable length, not a common word)
          const wordCount = possibleName.split(/\s+/).length;
          const isCommonWord = possibleName.match(/^(Peki|Tamam|Evet|Eee|Öncelikle|Yani|Şu|Burada|Sonra|Şimdi|Işimden|Mezun|Öyle|Feminist|Çok|Birazdan|Böyle)/i);
          
          if (!isCommonWord && possibleName.length > 1 && possibleName.length < 50 && wordCount <= 3) {
            // Check if this name matches any speaker name or SPEAKER_XX
            const speakerMatch = possibleName.match(/(SPEAKER_\d+)/);
            if (speakerMatch) {
              speakerId = speakerMatch[1];
              timestamp = normalizeTimestamp(timestampStr);
              content = remainingContent;
            } else {
              // Try to match with known speaker names (case-insensitive)
              let matched = false;
              for (const [sid, name] of Object.entries(speakerMap)) {
                if (name.toLowerCase() === possibleName.toLowerCase() || 
                    possibleName.toLowerCase().includes(name.toLowerCase()) || 
                    name.toLowerCase().includes(possibleName.toLowerCase())) {
                  speakerId = sid;
                  timestamp = normalizeTimestamp(timestampStr);
                  content = remainingContent;
                  matched = true;
                  break;
                }
              }
              
              // If no match found, try to extract as a new speaker (this handles first speaker)
              if (!matched) {
                // Find next available speaker ID (start from 00)
                let nextId = null;
                for (let i = 0; i < 10; i++) {
                  const testId = `SPEAKER_${String(i).padStart(2, '0')}`;
                  if (!speakerMap[testId] || speakerMap[testId] === testId) {
                    nextId = testId;
                    break;
                  }
                }
                if (nextId) {
                  speakerId = nextId;
                  speakerMap[nextId] = possibleName;
                  state.speakerNames[nextId] = possibleName;
                  // Track original detected name
                  if (!state.originalDetectedNames[nextId]) {
                    state.originalDetectedNames[nextId] = [];
                  }
                  if (!state.originalDetectedNames[nextId].includes(possibleName)) {
                    state.originalDetectedNames[nextId].push(possibleName);
                  }
                  timestamp = normalizeTimestamp(timestampStr);
                  content = remainingContent;
                }
              }
            }
          }
        }
        
        // Pattern 3b: NAME timestamp (single space) - fallback
        // Handles: "Erdem 0:03", "ERDEM 0:03", "ERDEM Veziroglu 0:03"
        if (!timestamp || !speakerId) {
          const nameTimestampMatch2 = line.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s+(\d{1,2}:\d{1,2}(?::\d{2})?)(?:\s+(.*))?$/);
          if (nameTimestampMatch2) {
            const possibleName = nameTimestampMatch2[1].trim();
            const timestampStr = nameTimestampMatch2[2];
            const remainingContent = nameTimestampMatch2[3] ? nameTimestampMatch2[3].trim() : '';
            
            // Check if it's a valid name (1-3 words, reasonable length, not a common word)
            const wordCount = possibleName.split(/\s+/).length;
            const isCommonWord = possibleName.match(/^(Peki|Tamam|Evet|Eee|Öncelikle|Yani|Şu|Burada|Sonra|Şimdi|Işimden|Mezun|Öyle|Feminist|Çok|Birazdan|Böyle)/i);
            
            if (!isCommonWord && possibleName.length > 1 && possibleName.length < 50 && wordCount <= 3) {
              // Check if this name matches any speaker name or SPEAKER_XX
              const speakerMatch = possibleName.match(/(SPEAKER_\d+)/);
              if (speakerMatch) {
                speakerId = speakerMatch[1];
                timestamp = normalizeTimestamp(timestampStr);
                content = remainingContent;
              } else {
                // Try to match with known speaker names (case-insensitive)
                let matched = false;
                for (const [sid, name] of Object.entries(speakerMap)) {
                  if (name.toLowerCase() === possibleName.toLowerCase() || 
                      possibleName.toLowerCase().includes(name.toLowerCase()) || 
                      name.toLowerCase().includes(possibleName.toLowerCase())) {
                    speakerId = sid;
                    timestamp = normalizeTimestamp(timestampStr);
                    content = remainingContent;
                    matched = true;
                    break;
                  }
                }
                
                // If no match found, try to extract as a new speaker
                if (!matched) {
                  let nextId = null;
                  for (let i = 0; i < 10; i++) {
                    const testId = `SPEAKER_${String(i).padStart(2, '0')}`;
                    if (!speakerMap[testId] || speakerMap[testId] === testId) {
                      nextId = testId;
                      break;
                    }
                  }
                  if (nextId) {
                    speakerId = nextId;
                    speakerMap[nextId] = possibleName;
                    state.speakerNames[nextId] = possibleName;
                    timestamp = normalizeTimestamp(timestampStr);
                    content = remainingContent;
                  }
                }
              }
            }
          }
        }
        
        if (!timestamp || !speakerId) {
          // Pattern 4: timestamp NAME (timestamp BEFORE name)
          timestamp = extractTimestamp(line);
          if (timestamp) {
            // Look for SPEAKER_XX pattern
            const speakerMatch = line.match(/(SPEAKER_\d+)/);
            if (speakerMatch) {
              speakerId = speakerMatch[1];
              content = line.replace(/\[?[\d:]+\]?\s*/g, '').replace(/SPEAKER_\d+:\s*/g, '').trim();
            } else {
              // Try to find speaker name after timestamp
              // Support lowercase, uppercase, and mixed case names
              const nameMatch = line.replace(/\[?[\d:]+\]?\s*/, '').match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)(?:\s|$)/);
              if (nameMatch) {
                const possibleName = nameMatch[1].trim();
                const wordCount = possibleName.split(/\s+/).length;
                // Only consider if it looks like a name (1-3 words, reasonable length)
                if (possibleName.length > 1 && possibleName.length < 50 && wordCount <= 3) {
                  for (const [sid, name] of Object.entries(speakerMap)) {
                    // Case-insensitive comparison
                    if (name.toLowerCase() === possibleName.toLowerCase() || 
                        possibleName.toLowerCase().includes(name.toLowerCase()) || 
                        name.toLowerCase().includes(possibleName.toLowerCase())) {
                      speakerId = sid;
                      content = line.replace(/\[?[\d:]+\]?\s*/, '').replace(possibleName, '').trim();
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    
    if (timestamp && speakerId) {
      foundAnyMatch = true;
      // If we have a previous speaker, add their accumulated text
      if (currentSpeaker && currentTimestamp) {
        if (currentText.length > 0) {
          formattedLines.push(currentText.join(' '));
          formattedLines.push('');
        }
      }
      
      // Get speaker name (use custom name if available, otherwise use SPEAKER_XX)
      let speakerName = speakerMap[speakerId] || speakerId;
      
      // Format: timestamp speaker_name (timestamp BEFORE name, on same line)
      formattedLines.push(`${timestamp} ${speakerName}`);
      
      // Start accumulating text for this speaker
      currentSpeaker = speakerName;
      currentTimestamp = timestamp;
      currentText = content ? [content] : [];
    } else if (timestamp) {
      // Found timestamp but no speaker ID - might be already formatted
      // Pattern: timestamp NAME (already formatted)
      const nameMatch = line.replace(/\[?[\d:]+\]?\s*/, '').match(/^([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)(?:\s|$)/);
      if (nameMatch) {
        foundAnyMatch = true;
        const possibleName = nameMatch[1].trim();
        // Check if this name matches any speaker name
        let matchedSpeakerId = null;
        for (const [sid, name] of Object.entries(speakerMap)) {
          if (name.toLowerCase() === possibleName.toLowerCase() || 
              possibleName.toLowerCase().includes(name.toLowerCase()) || 
              name.toLowerCase().includes(possibleName.toLowerCase())) {
            matchedSpeakerId = sid;
            break;
          }
        }
        
        if (matchedSpeakerId) {
          // If we have a previous speaker, add their accumulated text
          if (currentSpeaker && currentTimestamp && currentText.length > 0) {
            formattedLines.push(currentText.join(' '));
            formattedLines.push('');
          }
          
          const speakerName = speakerMap[matchedSpeakerId] || matchedSpeakerId;
          formattedLines.push(`${timestamp} ${speakerName}`);
          
          const remainingContent = line.replace(/\[?[\d:]+\]?\s*/, '').replace(possibleName, '').trim();
          currentSpeaker = speakerName;
          currentTimestamp = timestamp;
          currentText = remainingContent ? [remainingContent] : [];
        } else {
          // Unknown speaker, preserve line as-is
          formattedLines.push(line);
        }
      } else {
        // Continuation of text
        if (currentText.length > 0 || (line.length > 0 && currentSpeaker)) {
          currentText.push(line);
        }
      }
    } else {
      // Continuation of text - add to current speaker's text
      // This handles cases where content is on the next line after "NAME timestamp"
      if (currentSpeaker && currentTimestamp) {
        currentText.push(line);
      } else if (currentText.length > 0) {
        currentText.push(line);
      } else if (line.length > 0 && !foundAnyMatch) {
        // If we haven't found any matches yet, preserve the line
        formattedLines.push(line);
      }
    }
  }
  
  // Add last speaker's text if any (including first speaker)
  if (currentSpeaker && currentTimestamp) {
    if (currentText.length > 0) {
      formattedLines.push(currentText.join(' '));
    }
  }
  
  // Remove "stopped transcription" lines at the end before storing
  const finalLines = formattedLines;
  const cleanedFinalLines = [];
  let foundStoppedTranscription = false;
  
  // Remove lines that contain "stopped transcription" (check from end)
  for (let i = finalLines.length - 1; i >= 0; i--) {
    const line = finalLines[i];
    const trimmed = line.trim();
    
    // Check if this line contains "stopped transcription"
    if (trimmed.match(/.*stopped transcription/i) || trimmed.match(/.*stopped the transcription/i)) {
      foundStoppedTranscription = true;
      continue; // Skip this line
    }
    
    // If we found stopped transcription and this is an empty line, skip it too
    if (foundStoppedTranscription && trimmed.length === 0) {
      continue;
    }
    
    // If we found stopped transcription and hit content, stop removing
    if (foundStoppedTranscription && trimmed.length > 0) {
      foundStoppedTranscription = false;
    }
    
    // Add line if we're not in removal mode
    if (!foundStoppedTranscription) {
      cleanedFinalLines.unshift(line);
    }
  }
  
  // Update transcription text - only if we found matches, otherwise keep original
  // Always store the cleaned version (without metadata) in state.transcriptionText
  if (foundAnyMatch && cleanedFinalLines.length > 0) {
    const fixedText = cleanedFinalLines.join('\n').trim();
    state.transcriptionText = fixedText;
  } else {
    // If no pattern matches, store the filtered content (without titles)
    state.transcriptionText = text;
  }
  
  // Always use updateTranscriptionDisplay to apply timestamp toggle and speaker name replacements
  updateTranscriptionDisplay();
}

// Auto-detect speaker names from document
function autoDetectSpeakerNames(text) {
  const lines = text.split('\n');
  const speakerToName = {};
  const nameOrder = []; // Track order of appearance
  
  // Pattern 1: NAME   timestamp format (e.g., "ERDEM VEZİROĞLU   0:03", "Erdem   0:03", "ERDEM   0:03", "ERDEM Veziroglu   0:03")
  // This handles multiple spaces between name and timestamp
  // Supports: single name (lowercase or uppercase), name+surname, all caps, mixed case
  for (const line of lines) {
    // Match name pattern: can start with uppercase or lowercase, can be all caps, can have surname
    // Pattern: (word starting with letter) followed by optional (space + word) followed by 2+ spaces and timestamp
    const match = line.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s{2,}(\d{1,2}:\d{1,2}(?::\d{2})?)/);
    if (match) {
      const name = match[1].trim();
      // Skip if it's SPEAKER_XX or common false positives
      // Also skip if it looks like a sentence (too many words or common words)
      const wordCount = name.split(/\s+/).length;
      if (name.length > 1 && name.length < 50 && wordCount <= 3 &&
          !name.match(/^(SPEAKER_\d+|SPEAKER|Timestamp|Meeting|Recording|started|Peki|Tamam|Evet|Eee|Öncelikle|Yani|Şu|Burada|Sonra|Şimdi|Işimden|Mezun|Öyle|Feminist|Çok|Birazdan|Böyle)/i)) {
        // Add to order if not seen before
        if (!nameOrder.includes(name)) {
          nameOrder.push(name);
        }
      }
    }
  }
  
  // Pattern 1b: NAME (timestamp): format (e.g., "ERDEM VEZİROĞLU (0:03):", "Erdem (0:03):")
  for (const line of lines) {
    const match = line.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s*\((\d{1,2}:\d{1,2}(?::\d{2})?)\):?\s*/);
    if (match) {
      const name = match[1].trim();
      const wordCount = name.split(/\s+/).length;
      // Skip if it's SPEAKER_XX or common false positives
      if (name.length > 1 && name.length < 50 && wordCount <= 3 &&
          !name.match(/^(SPEAKER_\d+|SPEAKER|Timestamp|Meeting|Recording|started|Peki|Tamam|Evet|Eee|Öncelikle|Yani|Şu|Burada|Sonra|Şimdi|Işimden|Mezun|Öyle|Feminist|Çok|Birazdan|Böyle)/i) &&
          !nameOrder.includes(name)) {
        nameOrder.push(name);
      }
    }
  }
  
  // Pattern 1c: NAME timestamp format (e.g., "ERDEM VEZİROĞLU 0:03", "Erdem 0:03") - single space
  for (const line of lines) {
    const match = line.match(/^([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s+(\d{1,2}:\d{1,2}(?::\d{2})?)(?:\s|$|:)/);
    if (match) {
      const name = match[1].trim();
      const wordCount = name.split(/\s+/).length;
      // Skip if it's SPEAKER_XX or common false positives
      if (name.length > 1 && name.length < 50 && wordCount <= 3 &&
          !name.match(/^(SPEAKER_\d+|SPEAKER|Timestamp|Meeting|Recording|started|Peki|Tamam|Evet|Eee|Öncelikle|Yani|Şu|Burada|Sonra|Şimdi|Işimden|Mezun|Öyle|Feminist|Çok|Birazdan|Böyle)/i) &&
          !nameOrder.includes(name)) {
        nameOrder.push(name);
      }
    }
  }
  
  // Pattern 2: [00:00:00] SPEAKER_XX: format - try to find names in content
  const speakerLines = text.match(/\[(\d{2}):(\d{2}):(\d{2})\]\s+(SPEAKER_\d+):\s*(.+)/g);
  if (speakerLines) {
    const speakerContent = {};
    speakerLines.forEach(line => {
      const match = line.match(/\[(\d{2}):(\d{2}):(\d{2})\]\s+(SPEAKER_\d+):\s*(.+)/);
      if (match) {
        const speakerId = match[4];
        const content = match[5];
        if (!speakerContent[speakerId]) {
          speakerContent[speakerId] = [];
        }
        speakerContent[speakerId].push(content);
      }
    });
    
    // For each speaker, try to find a name pattern
    Object.keys(speakerContent).forEach(speakerId => {
      const contents = speakerContent[speakerId];
      const nameCandidates = new Set();
      
      // Look for capitalized names at the start of content
      contents.forEach(content => {
        const nameMatch = content.match(/^([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü]+)*)\s+/);
        if (nameMatch) {
          const candidate = nameMatch[1].trim();
          if (candidate.length > 2 && candidate.length < 50 && 
              !candidate.match(/^(SPEAKER|Timestamp|Meeting|Recording|started|Ismim|Tamam)/i)) {
            nameCandidates.add(candidate);
          }
        }
      });
      
      if (nameCandidates.size > 0) {
        const names = Array.from(nameCandidates);
        names.sort((a, b) => b.length - a.length);
        speakerToName[speakerId] = names[0];
        // Also add to order if not present
        if (!nameOrder.includes(names[0])) {
          nameOrder.push(names[0]);
        }
      }
    });
  }
  
  // Pattern 3: timestamp NAME format (already formatted)
  for (const line of lines) {
    const match = line.match(/^(\d+:\d+)\s+([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)$/);
    if (match) {
      const name = match[2].trim();
      if (name.length > 2 && name.length < 50 && 
          !name.match(/^(SPEAKER_\d+)$/i) &&
          !nameOrder.includes(name)) {
        nameOrder.push(name);
      }
    }
  }
  
  // Map detected names to SPEAKER_XX IDs based on order
  // Get all SPEAKER_XX IDs found in the document
  const speakerIds = [];
  const speakerRegex = /(SPEAKER_\d+)/g;
  let match;
  while ((match = speakerRegex.exec(text)) !== null) {
    const speakerId = match[1];
    if (!speakerIds.includes(speakerId)) {
      speakerIds.push(speakerId);
    }
  }
  
  // Sort speaker IDs
  speakerIds.sort();
  
  // If no SPEAKER_XX IDs found but we have names, create IDs for them
  if (speakerIds.length === 0 && nameOrder.length > 0) {
    for (let i = 0; i < nameOrder.length; i++) {
      const speakerId = `SPEAKER_${String(i).padStart(2, '0')}`;
      speakerIds.push(speakerId);
      speakerToName[speakerId] = nameOrder[i];
    }
  } else if (speakerIds.length > 0 && nameOrder.length > 0) {
    // Map names to speaker IDs based on order of appearance
    nameOrder.forEach((name, index) => {
      if (index < speakerIds.length) {
        const speakerId = speakerIds[index];
        speakerToName[speakerId] = name;
      }
    });
  }
  
  // Update speaker names in state - ensure all detected names are stored
  Object.keys(speakerToName).forEach(speakerId => {
    const detectedName = speakerToName[speakerId];
    if (detectedName && detectedName !== speakerId) {
      // Store the detected name
      if (!state.speakerNames[speakerId] || state.speakerNames[speakerId] === speakerId) {
        state.speakerNames[speakerId] = detectedName;
      }
      // Track original detected names for this speaker
      if (!state.originalDetectedNames[speakerId]) {
        state.originalDetectedNames[speakerId] = [];
      }
      if (!state.originalDetectedNames[speakerId].includes(detectedName)) {
        state.originalDetectedNames[speakerId].push(detectedName);
      }
    }
  });
  
  // Also map names from nameOrder directly to state if they weren't mapped yet
  nameOrder.forEach((name, index) => {
    let speakerId;
    if (speakerIds.length > 0 && index < speakerIds.length) {
      speakerId = speakerIds[index];
    } else {
      // Create new speaker ID if needed
      speakerId = `SPEAKER_${String(index).padStart(2, '0')}`;
    }
    
    // Only update if not already set or if current value is just the speaker ID
    if (!state.speakerNames[speakerId] || state.speakerNames[speakerId] === speakerId) {
      state.speakerNames[speakerId] = name;
    }
    // Track original detected names
    if (!state.originalDetectedNames[speakerId]) {
      state.originalDetectedNames[speakerId] = [];
    }
    if (!state.originalDetectedNames[speakerId].includes(name)) {
      state.originalDetectedNames[speakerId].push(name);
    }
  });
  
  // Update speaker count if we found more speakers
  const totalSpeakers = Math.max(speakerIds.length, nameOrder.length);
  if (totalSpeakers > parseInt(elements.speakerCount.value)) {
    elements.speakerCount.value = totalSpeakers;
  }
  
  return Object.keys(speakerToName);
}


// Copy to clipboard
elements.copyBtn.addEventListener('click', async () => {
  // Get text content - remove HTML tags if present
  let text = elements.transcriptionText.textContent || elements.transcriptionText.innerText;
  // If empty, try to get from innerHTML and strip tags
  if (!text || text.trim().length === 0) {
    text = elements.transcriptionText.innerHTML
      .replace(/<strong>(.*?)<\/strong>/g, '**$1**')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');
  }
  try {
    await navigator.clipboard.writeText(text);
    const originalText = elements.copyBtn.innerHTML;
    elements.copyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px;">check</span><span class="truncate">Copied!</span>';
    setTimeout(() => {
      elements.copyBtn.innerHTML = originalText;
    }, 2000);
  } catch (error) {
    console.error('Failed to copy:', error);
  }
});

// Download - show format selection
elements.downloadBtn.addEventListener('click', async () => {
  // Get text content - remove HTML tags if present, convert back to markdown format
  let text = elements.transcriptionText.textContent || elements.transcriptionText.innerText;
  // If empty or seems like HTML, extract from innerHTML
  if (!text || text.trim().length === 0 || elements.transcriptionText.innerHTML.includes('<')) {
    text = elements.transcriptionText.innerHTML
      .replace(/<strong>(.*?)<\/strong>/g, '**$1**')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .trim();
  }
  
  // Generate filename based on speaker names: "meeting_with_{speaker1}_and_{speaker2}"
  let fileName = 'meeting';
  
  // Get all speaker names (excluding default SPEAKER_XX IDs)
  const speakerNames = [];
  Object.values(state.speakerNames).forEach(name => {
    if (name && !name.match(/^SPEAKER_\d+$/)) {
      speakerNames.push(name);
    }
  });
  
  // Remove duplicates (case-insensitive)
  const uniqueNames = [];
  const seenLower = new Set();
  speakerNames.forEach(name => {
    const lower = name.toLowerCase();
    if (!seenLower.has(lower)) {
      seenLower.add(lower);
      uniqueNames.push(name);
    }
  });
  
  // Format filename based on number of speakers
  if (uniqueNames.length === 0) {
    fileName = 'meeting';
  } else if (uniqueNames.length === 1) {
    fileName = `meeting_with_${uniqueNames[0].toLowerCase().replace(/\s+/g, '_')}`;
  } else if (uniqueNames.length === 2) {
    fileName = `meeting_with_${uniqueNames[0].toLowerCase().replace(/\s+/g, '_')}_and_${uniqueNames[1].toLowerCase().replace(/\s+/g, '_')}`;
  } else {
    // For 3+ speakers: "meeting_with_{speaker1}_and_{speaker2}_and_others"
    const firstTwo = uniqueNames.slice(0, 2).map(n => n.toLowerCase().replace(/\s+/g, '_')).join('_and_');
    fileName = `meeting_with_${firstTwo}_and_others`;
  }
  
  // Show format selection dialog
  const format = await window.electronAPI.selectExportFormat();
  
  if (!format || format === 'cancel') {
    return;
  }
  
  if (format === 'txt') {
    // Export as TXT
  const result = await window.electronAPI.saveFile({
      defaultPath: `${fileName}.txt`,
    content: text,
      format: 'txt',
    filters: [
      { name: 'Text Files', extensions: ['txt'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  
  if (result.success) {
    const originalText = elements.downloadBtn.innerHTML;
    elements.downloadBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px;">check</span><span class="truncate">Saved!</span>';
    setTimeout(() => {
      elements.downloadBtn.innerHTML = originalText;
    }, 2000);
  }
  } else if (format === 'docx') {
    // Export as DOCX
    const result = await window.electronAPI.saveFile({
      defaultPath: `${fileName}.docx`,
      content: text,
      format: 'docx',
      filters: [
        { name: 'Word Documents', extensions: ['docx'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    
    if (result.success) {
      const originalText = elements.downloadBtn.innerHTML;
      elements.downloadBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px;">check</span><span class="truncate">Saved!</span>';
      setTimeout(() => {
        elements.downloadBtn.innerHTML = originalText;
      }, 2000);
    }
  }
});

// Settings Modal
if (elements.settingsBtn && elements.settingsModal) {
  elements.settingsBtn.addEventListener('click', async () => {
    elements.settingsModal.classList.remove('hidden');
    await loadSettingsInfo();
  });

  elements.closeSettingsBtn.addEventListener('click', () => {
    elements.settingsModal.classList.add('hidden');
  });

  // Close on backdrop click
  elements.settingsModal.addEventListener('click', (e) => {
    if (e.target === elements.settingsModal) {
      elements.settingsModal.classList.add('hidden');
    }
  });

  // Refresh models button
  if (elements.refreshModelsBtn) {
    elements.refreshModelsBtn.addEventListener('click', async () => {
      await loadSettingsInfo();
    });
  }
  
  // Tab switching functionality
  const settingsTabs = document.querySelectorAll('.settings-tab');
  const settingsTabContents = document.querySelectorAll('.settings-tab-content');
  
  settingsTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.dataset.tab;
      
      // Update tab buttons
      settingsTabs.forEach(t => {
        t.classList.remove('active', 'border-primary', 'text-primary');
        t.classList.add('border-transparent', 'text-gray-500', 'dark:text-gray-400');
      });
      tab.classList.add('active', 'border-primary', 'text-primary');
      tab.classList.remove('border-transparent', 'text-gray-500', 'dark:text-gray-400');
      
      // Update tab content
      settingsTabContents.forEach(content => {
        content.classList.add('hidden');
      });
      const targetContent = document.getElementById(`tab-${targetTab}`);
      if (targetContent) {
        targetContent.classList.remove('hidden');
      }
    });
  });
}

async function deleteModel(modelName) {
  try {
    const result = await window.electronAPI.deleteWhisperModel(modelName);
    if (result.success) {
      // Remove from downloaded models map (Whisper models)
      state.downloadedModels.delete(`whisper:${modelName.toLowerCase()}`);
      // Also remove normalized names
      if (modelName === 'large-v2' || modelName === 'large-v3') {
        state.downloadedModels.delete('whisper:large');
      }
      // Update model size dropdown
      if (elements.transcriptionMode && elements.modelSelect) {
        updateModelSizeOptions(elements.transcriptionMode.value);
      }
      // Reload models list
      await loadSettingsInfo();
    } else {
      alert('Error deleting model: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Error deleting model:', error);
    alert('Error deleting model: ' + error.message);
  }
}

// Cache management
if (elements.clearWhisperCacheBtn) {
  elements.clearWhisperCacheBtn.addEventListener('click', async () => {
    if (confirm('Are you sure you want to delete all Whisper models? This will free up disk space but models will need to be downloaded again when used.')) {
      await clearCache('whisper');
    }
  });
}

if (elements.clearHFCacheBtn) {
  elements.clearHFCacheBtn.addEventListener('click', async () => {
    if (confirm('Are you sure you want to delete all Hugging Face cached models? This will free up disk space but models will need to be downloaded again when used.')) {
      await clearCache('huggingface');
    }
  });
}

if (elements.clearAllCacheBtn) {
  elements.clearAllCacheBtn.addEventListener('click', async () => {
    if (confirm('⚠️ WARNING: This will delete ALL cached models (Whisper and Hugging Face). This action cannot be undone. Are you sure?')) {
      await clearCache('all');
    }
  });
}

async function clearCache(cacheType) {
  try {
    const result = await window.electronAPI.clearCache(cacheType);
    if (result.success) {
      alert(`Cache cleared successfully! ${result.message || ''}`);
      // Reload settings info
      await loadSettingsInfo();
    } else {
      alert('Error clearing cache: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Error clearing cache:', error);
    alert('Error clearing cache: ' + error.message);
  }
}

// Update model size dropdown options with download status
function updateModelSizeOptions(mode) {
  if (!elements.modelSelect) return;
  
  const currentModel = elements.modelSelect.value;
  let options = [];
  
  if (mode === 'faster-whisper') {
    options = [
      { value: 'tiny', label: 'Tiny' },
      { value: 'base', label: 'Base' },
      { value: 'small', label: 'Small' },
      { value: 'medium', label: 'Medium' },
      { value: 'large-v2', label: 'Large v2' },
      { value: 'large-v3', label: 'Large v3' }
    ];
  } else if (mode === 'whisper') {
    options = [
      { value: 'base', label: 'Base' },
      { value: 'small', label: 'Small' },
      { value: 'medium', label: 'Medium' },
      { value: 'large', label: 'Large' }
    ];
  } else if (mode === 'google-cloud') {
    options = [
      { value: 'base', label: 'Base' }
    ];
  }
  
  // Build options HTML with download status
  // Determine model type based on current transcription mode
  const currentMode = elements.transcriptionMode ? elements.transcriptionMode.value : 'whisper';
  const modelType = currentMode === 'faster-whisper' ? 'faster-whisper' : 'whisper';
  
  elements.modelSelect.innerHTML = options.map(opt => {
    // Check if model is downloaded for the current model type
    const modelKey = `${modelType}:${opt.value.toLowerCase()}`;
    const isDownloaded = state.downloadedModels.has(modelKey) || 
                        state.downloadedModels.has(`${modelType}:${opt.value}`) ||
                        (opt.value.toLowerCase() === 'large' && (
                          state.downloadedModels.has(`${modelType}:large-v2`) ||
                          state.downloadedModels.has(`${modelType}:large-v3`)
                        ));
    const statusIcon = isDownloaded ? '✓' : '⬇';
    const statusText = isDownloaded ? 'Ready' : 'Download Required';
    return `<option value="${opt.value}">${opt.label} ${statusIcon} ${statusText}</option>`;
  }).join('');
  
  // Try to restore previous selection or default to base
  const optionValues = options.map(o => o.value);
  if (optionValues.includes(currentModel)) {
    elements.modelSelect.value = currentModel;
  } else if (optionValues.includes('base')) {
    elements.modelSelect.value = 'base';
  } else if (optionValues.length > 0) {
    elements.modelSelect.value = optionValues[0];
  }
}

async function loadSettingsInfo() {
  try {
    console.log('Loading settings info...');
    // Load Whisper models
    const modelsInfo = await window.electronAPI.getWhisperModels();
    console.log('Received models info:', modelsInfo);
    displayWhisperModels(modelsInfo);

    // Load diarization info
    const diarizationInfo = await window.electronAPI.getDiarizationInfo();
    console.log('Received diarization info:', diarizationInfo);
    displayDiarizationInfo(diarizationInfo);

    // Load Hugging Face token
    const hfToken = await window.electronAPI.getHFToken();
    displayHFToken(hfToken);

    // Load Google Cloud credentials
    const gcCredentials = await window.electronAPI.getGCCredentials();
    console.log('Received GC credentials info:', gcCredentials);
    displayGCCredentials(gcCredentials);

    // Load system info
    const systemInfo = await window.electronAPI.getSystemInfo();
    console.log('Received system info:', systemInfo);
    displaySystemInfo(systemInfo);
  } catch (error) {
    console.error('Error loading settings info:', error);
    // Show error in UI
    if (elements.whisperModelsList) {
      elements.whisperModelsList.innerHTML = `
        <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg">
          <div class="flex items-center gap-3">
            <span class="material-symbols-outlined text-red-500">error</span>
            <span class="text-sm text-red-600 dark:text-red-400">Error loading models: ${error.message}</span>
          </div>
        </div>
      `;
    }
    if (elements.fasterWhisperModelsList) {
      elements.fasterWhisperModelsList.innerHTML = `
        <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg">
          <div class="flex items-center gap-3">
            <span class="material-symbols-outlined text-red-500">error</span>
            <span class="text-sm text-red-600 dark:text-red-400">Error loading models: ${error.message}</span>
          </div>
        </div>
      `;
    }
  }
}

function displayWhisperModels(modelsInfo) {
  if (!elements.whisperModelsList || !elements.fasterWhisperModelsList) return;
  
  // Separate models by type
  const whisperModels = [];
  const fasterWhisperModels = [];
  
  if (modelsInfo && Array.isArray(modelsInfo)) {
    modelsInfo.forEach(model => {
      const modelType = model.type || 'whisper';
      const modelKey = `${modelType}:${model.name.toLowerCase()}`;
      state.downloadedModels.set(modelKey, true);
      
      // Also add normalized names for whisper mode (large-v2, large-v3 -> large)
      if (modelType === 'whisper' && (model.name === 'large-v2' || model.name === 'large-v3')) {
        state.downloadedModels.set('whisper:large', true);
      }
      
      // Separate by type
      if (modelType === 'faster-whisper') {
        fasterWhisperModels.push(model);
      } else {
        whisperModels.push(model);
      }
    });
  }
  
  // Update model size dropdown if it exists
  if (elements.transcriptionMode && elements.modelSelect) {
    updateModelSizeOptions(elements.transcriptionMode.value);
  }

  const modelSizes = {
    'tiny': '~75 MB',
    'base': '~140 MB',
    'small': '~460 MB',
    'medium': '~1.5 GB',
    'large': '~3 GB',
    'large-v2': '~3 GB',
    'large-v3': '~3 GB'
  };

  const modelDescriptions = {
    'tiny': 'Fastest, lower accuracy',
    'base': 'Fast, good accuracy',
    'small': 'Better accuracy',
    'medium': 'Best balance',
    'large': 'Best accuracy, slowest',
    'large-v2': 'Great accuracy (v2)',
    'large-v3': 'Best accuracy (v3)'
  };
  
  // Display Whisper models
  if (whisperModels.length === 0) {
    elements.whisperModelsList.innerHTML = `
      <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-gray-400">info</span>
          <span class="text-sm text-gray-600 dark:text-gray-400">No Whisper models downloaded yet</span>
        </div>
      </div>
    `;
  } else {
    elements.whisperModelsList.innerHTML = whisperModels.map(model => `
    <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg border border-gray-200 dark:border-[#282e39]">
      <div class="flex items-center gap-3 flex-1">
        <span class="material-symbols-outlined text-green-500">check_circle</span>
        <div class="flex-1">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium text-gray-900 dark:text-white">${model.name.toUpperCase()}</span>
          </div>
          <div class="text-xs text-gray-500 dark:text-gray-400 mt-1">${modelDescriptions[model.name] || 'Unknown'}</div>
        </div>
      </div>
      <div class="flex items-center gap-4">
        <div class="text-right">
          <div class="text-xs font-medium text-gray-900 dark:text-white">${model.size || 'Unknown'}</div>
          <div class="text-xs text-gray-500 dark:text-gray-400">${modelSizes[model.name] || ''}</div>
        </div>
          <button class="deleteModelBtn flex items-center justify-center w-8 h-8 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 transition-colors" data-model="${model.name}" data-type="whisper" title="Delete model">
          <span class="material-symbols-outlined" style="font-size: 18px;">delete</span>
        </button>
      </div>
    </div>
  `).join('');
  }
  
  // Display Faster-Whisper models
  if (fasterWhisperModels.length === 0) {
    elements.fasterWhisperModelsList.innerHTML = `
      <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-gray-400">info</span>
          <span class="text-sm text-gray-600 dark:text-gray-400">No Faster-Whisper models downloaded yet</span>
        </div>
      </div>
    `;
  } else {
    elements.fasterWhisperModelsList.innerHTML = fasterWhisperModels.map(model => `
      <div class="flex items-center justify-between p-3 bg-white dark:bg-background-dark rounded-lg border border-gray-200 dark:border-[#282e39]">
        <div class="flex items-center gap-3 flex-1">
          <span class="material-symbols-outlined text-green-500">check_circle</span>
          <div class="flex-1">
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium text-gray-900 dark:text-white">${model.name.toUpperCase()}</span>
              <span class="text-xs px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded">Faster ⚡</span>
            </div>
            <div class="text-xs text-gray-500 dark:text-gray-400 mt-1">${modelDescriptions[model.name] || 'Unknown'}</div>
          </div>
        </div>
        <div class="flex items-center gap-4">
          <div class="text-right">
            <div class="text-xs font-medium text-gray-900 dark:text-white">${model.size || 'Unknown'}</div>
            <div class="text-xs text-gray-500 dark:text-gray-400">${modelSizes[model.name] || ''}</div>
          </div>
        </div>
      </div>
    `).join('');
  }

  // Add delete button event listeners
  document.querySelectorAll('.deleteModelBtn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const modelName = e.currentTarget.dataset.model;
      if (confirm(`Are you sure you want to delete the ${modelName} model? This will free up disk space but you'll need to download it again for future use.`)) {
        await deleteModel(modelName);
      }
    });
  });
}

function displayDiarizationInfo(info) {
  if (!elements.diarizationInfo) return;

  let html = '';

  // Local diarization
  html += `
    <div class="p-3 bg-white dark:bg-background-dark rounded-lg mb-3">
      <div class="flex items-center justify-between mb-2">
        <span class="text-sm font-medium text-gray-900 dark:text-white">Local Diarization</span>
        <span class="text-xs px-2 py-1 rounded ${info.localAvailable ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'}">
          ${info.localAvailable ? 'Available' : 'Not Available'}
        </span>
      </div>
      <p class="text-xs text-gray-500 dark:text-gray-400">Uses resemblyzer and scikit-learn (works offline)</p>
    </div>
  `;

  // Hugging Face diarization
  html += `
    <div class="p-3 bg-white dark:bg-background-dark rounded-lg">
      <div class="flex items-center justify-between mb-2">
        <span class="text-sm font-medium text-gray-900 dark:text-white">Hugging Face Diarization</span>
        <span class="text-xs px-2 py-1 rounded ${info.hfAvailable ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'}">
          ${info.hfAvailable ? 'Available' : 'Not Available'}
        </span>
      </div>
      <p class="text-xs text-gray-500 dark:text-gray-400 mb-2">Uses pyannote.audio models (downloaded and cached locally)</p>
      ${info.hfModels && info.hfModels.length > 0 ? `
        <div class="mt-2 space-y-1">
          ${info.hfModels.map(model => `
            <div class="text-xs text-gray-600 dark:text-gray-400 flex items-center gap-2">
              <span class="material-symbols-outlined text-xs">check</span>
              <span>${model}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;

  elements.diarizationInfo.innerHTML = html;
}

function displaySystemInfo(info) {
  if (!elements.pythonVersion || !elements.whisperCacheDir || !elements.hfCacheDir) return;

  if (info.pythonVersion) {
    elements.pythonVersion.textContent = info.pythonVersion;
  }
  if (info.whisperCacheDir) {
    elements.whisperCacheDir.textContent = info.whisperCacheDir;
  }
  if (info.hfCacheDir) {
    elements.hfCacheDir.textContent = info.hfCacheDir;
  }
  
  // Display GPU info
  const gpuStatus = document.getElementById('gpuStatus');
  const gpuDevice = document.getElementById('gpuDevice');
  
  if (gpuStatus && gpuDevice) {
    if (info.gpuAvailable) {
      gpuStatus.textContent = 'Available';
      gpuStatus.className = 'text-xs px-2 py-0.5 rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400';
      gpuDevice.textContent = info.gpuName || info.gpuDevice || 'GPU';
    } else {
      gpuStatus.textContent = 'Not Available';
      gpuStatus.className = 'text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400';
      gpuDevice.textContent = 'CPU only';
    }
  }
}

// Hugging Face Token management
function displayGCCredentials(credentialsInfo) {
  if (!elements.gcCredentialsPath || !elements.gcCredentialsStatus) return;

  if (credentialsInfo && credentialsInfo.success && credentialsInfo.path) {
    const fileName = credentialsInfo.path.split(/[/\\]/).pop();
    elements.gcCredentialsPath.value = fileName;
    elements.gcCredentialsStatus.textContent = 'Set';
    elements.gcCredentialsStatus.classList.remove('bg-gray-100', 'dark:bg-gray-800', 'text-gray-600', 'dark:text-gray-400');
    elements.gcCredentialsStatus.classList.add('bg-green-100', 'dark:bg-green-900/30', 'text-green-700', 'dark:text-green-400');
  } else {
    elements.gcCredentialsPath.value = '';
    elements.gcCredentialsStatus.textContent = 'Not Set';
    elements.gcCredentialsStatus.classList.remove('bg-green-100', 'dark:bg-green-900/30', 'text-green-700', 'dark:text-green-400');
    elements.gcCredentialsStatus.classList.add('bg-gray-100', 'dark:bg-gray-800', 'text-gray-600', 'dark:text-gray-400');
  }
}

function displayHFToken(tokenInfo) {
  if (!elements.hfTokenInput || !elements.hfTokenStatus) return;

  if (tokenInfo && tokenInfo.success && tokenInfo.token) {
    // Store full token but keep it hidden
    elements.hfTokenInput.value = tokenInfo.token;
    elements.hfTokenInput.type = 'password'; // Keep it hidden
    elements.hfTokenStatus.textContent = 'Set';
    elements.hfTokenStatus.className = 'text-xs px-2 py-1 rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400';
    // Show masked version in placeholder
    const masked = tokenInfo.token.substring(0, 7) + '...' + tokenInfo.token.substring(tokenInfo.token.length - 4);
    elements.hfTokenInput.placeholder = masked;
  } else {
    elements.hfTokenInput.value = '';
    elements.hfTokenInput.placeholder = 'hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
    elements.hfTokenStatus.textContent = 'Not Set';
    elements.hfTokenStatus.className = 'text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400';
  }
}

// Help button handlers
if (elements.hfTokenHelpBtn && elements.hfTokenHelp) {
  elements.hfTokenHelpBtn.addEventListener('click', () => {
    elements.hfTokenHelp.classList.toggle('hidden');
  });
}

if (elements.gcCredentialsHelpBtn && elements.gcCredentialsHelp) {
  elements.gcCredentialsHelpBtn.addEventListener('click', () => {
    elements.gcCredentialsHelp.classList.toggle('hidden');
  });
}

if (elements.saveHFTokenBtn && elements.hfTokenInput) {
  // Transcription mode change handler - show/hide relevant options
  if (elements.transcriptionMode) {
    const updateModeUI = () => {
      const mode = elements.transcriptionMode.value;
      const modelSelectLabel = elements.modelSelect ? elements.modelSelect.closest('label') : null;
      const diarizationSelectLabel = elements.diarizationSelect ? elements.diarizationSelect.closest('label') : null;
      const speakerCountDiv = elements.speakerCount ? elements.speakerCount.closest('.flex.items-center.justify-between') : null;
      const deviceSelectLabel = elements.deviceSelect ? elements.deviceSelect.closest('label') : null;
      const fastModeLabel = elements.fastMode ? elements.fastMode.closest('label') : null;
      const chunkDurationLabel = elements.chunkDuration ? elements.chunkDuration.closest('label') : null;
      
      // Show/hide faster-whisper note
      if (elements.fasterWhisperNote) {
        if (mode === 'faster-whisper') {
          elements.fasterWhisperNote.classList.remove('hidden');
        } else {
          elements.fasterWhisperNote.classList.add('hidden');
        }
      }
      
      // Update model size options dynamically based on selected transcription model
      updateModelSizeOptions(mode);
      
      if (mode === 'google-cloud') {
        // Hide local-only options for Google Cloud
        if (modelSelectLabel) modelSelectLabel.style.display = 'none';
        if (diarizationSelectLabel) diarizationSelectLabel.style.display = 'none';
        if (speakerCountDiv) speakerCountDiv.style.display = 'none';
        if (deviceSelectLabel) deviceSelectLabel.style.display = 'none';
        if (fastModeLabel) fastModeLabel.style.display = 'none';
        if (chunkDurationLabel) chunkDurationLabel.style.display = 'none';
        if (elements.fasterWhisperNote) elements.fasterWhisperNote.classList.add('hidden');
      } else {
        // Show all options for whisper or faster-whisper modes
        if (modelSelectLabel) modelSelectLabel.style.display = 'flex';
        if (diarizationSelectLabel) diarizationSelectLabel.style.display = 'flex';
        if (speakerCountDiv) speakerCountDiv.style.display = 'flex';
        if (deviceSelectLabel) deviceSelectLabel.style.display = 'flex';
        if (fastModeLabel) fastModeLabel.style.display = 'flex';
        if (chunkDurationLabel) chunkDurationLabel.style.display = 'flex';
      }
    };
    
    elements.transcriptionMode.addEventListener('change', updateModeUI);
    
    // Trigger initial state
    updateModeUI();
  }

  // Google Cloud credentials file selection
  if (elements.selectGCCredentialsBtn) {
    elements.selectGCCredentialsBtn.addEventListener('click', async () => {
      try {
        elements.selectGCCredentialsBtn.disabled = true;
        elements.selectGCCredentialsBtn.textContent = 'Selecting...';
        
        // Use Electron's file dialog to select credentials file
        const result = await window.electronAPI.selectGCCredentialsFile();
        
        if (result.success && result.filePath) {
          // Save the selected file path
          const saveResult = await window.electronAPI.saveGCCredentials(result.filePath);
          
          if (saveResult.success) {
            const fileName = result.filePath.split(/[/\\]/).pop();
            elements.gcCredentialsPath.value = fileName;
            elements.gcCredentialsStatus.textContent = 'Set';
            elements.gcCredentialsStatus.classList.remove('bg-gray-100', 'dark:bg-gray-800', 'text-gray-600', 'dark:text-gray-400');
            elements.gcCredentialsStatus.classList.add('bg-green-100', 'dark:bg-green-900/30', 'text-green-700', 'dark:text-green-400');
          } else {
            alert('Error saving credentials: ' + (saveResult.error || 'Unknown error'));
          }
        }
      } catch (error) {
        console.error('Error selecting Google Cloud credentials:', error);
        alert('Error selecting credentials: ' + error.message);
      } finally {
        elements.selectGCCredentialsBtn.disabled = false;
        elements.selectGCCredentialsBtn.textContent = 'Browse';
      }
    });
  }

  elements.saveHFTokenBtn.addEventListener('click', async () => {
    const token = elements.hfTokenInput.value.trim();
    
    if (!token) {
      alert('Please enter a Hugging Face token');
      return;
    }

    if (!token.startsWith('hf_')) {
      if (!confirm('The token doesn\'t start with "hf_". Are you sure this is a valid Hugging Face token?')) {
        return;
      }
    }

    try {
      elements.saveHFTokenBtn.disabled = true;
      elements.saveHFTokenBtn.textContent = 'Saving...';
      
      const result = await window.electronAPI.saveHFToken(token);
      
      if (result.success) {
        elements.hfTokenStatus.textContent = 'Saved';
        elements.hfTokenStatus.className = 'text-xs px-2 py-1 rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400';
        elements.hfTokenInput.type = 'password'; // Keep it hidden
        // Show success message briefly
        const originalText = elements.saveHFTokenBtn.textContent;
        elements.saveHFTokenBtn.textContent = 'Saved!';
        setTimeout(() => {
          elements.saveHFTokenBtn.textContent = 'Save';
        }, 2000);
      } else {
        alert('Error saving token: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error saving token:', error);
      alert('Error saving token: ' + error.message);
    } finally {
      elements.saveHFTokenBtn.disabled = false;
      if (elements.saveHFTokenBtn.textContent === 'Saving...') {
        elements.saveHFTokenBtn.textContent = 'Save';
      }
    }
  });
}

// Benchmark functionality
const benchmarkElements = {
  runBenchmarkBtn: document.getElementById('runBenchmarkBtn'),
  benchmarkModel: document.getElementById('benchmarkModel'),
  benchmarkProgress: document.getElementById('benchmarkProgress'),
  benchmarkProgressBar: document.getElementById('benchmarkProgressBar'),
  benchmarkStatus: document.getElementById('benchmarkStatus'),
  benchmarkResults: document.getElementById('benchmarkResults'),
  benchmarkAudioDuration: document.getElementById('benchmarkAudioDuration'),
  benchmarkProcessingTime: document.getElementById('benchmarkProcessingTime'),
  benchmarkRTF: document.getElementById('benchmarkRTF'),
  benchmarkRating: document.getElementById('benchmarkRating'),
  benchmarkModelUsed: document.getElementById('benchmarkModelUsed'),
  benchmarkSummary: document.getElementById('benchmarkSummary')
};

if (benchmarkElements.runBenchmarkBtn) {
  benchmarkElements.runBenchmarkBtn.addEventListener('click', async () => {
    // Hide previous results and show progress
    benchmarkElements.benchmarkResults.classList.add('hidden');
    benchmarkElements.benchmarkProgress.classList.remove('hidden');
    benchmarkElements.benchmarkProgressBar.style.width = '0%';
    benchmarkElements.benchmarkStatus.textContent = 'Initializing benchmark...';
    benchmarkElements.runBenchmarkBtn.disabled = true;
    benchmarkElements.runBenchmarkBtn.innerHTML = `
      <div class="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent"></div>
      <span>Running...</span>
    `;
    
    const selectedModel = benchmarkElements.benchmarkModel?.value || 'base';
    
    // Listen for progress updates
    window.electronAPI.onBenchmarkProgress((data) => {
      if (data.status) {
        benchmarkElements.benchmarkStatus.textContent = data.status;
      }
      if (data.progress) {
        benchmarkElements.benchmarkProgressBar.style.width = `${data.progress}%`;
      }
    });
    
    try {
      const result = await window.electronAPI.runBenchmark({ model: selectedModel });
      
      // Hide progress
      benchmarkElements.benchmarkProgress.classList.add('hidden');
      
      if (result.success) {
        // Show results
        benchmarkElements.benchmarkResults.classList.remove('hidden');
        
        // Update result values
        benchmarkElements.benchmarkAudioDuration.textContent = `${result.audio_duration}s`;
        benchmarkElements.benchmarkProcessingTime.textContent = `${result.processing_time}s`;
        benchmarkElements.benchmarkRTF.textContent = `${result.rtf}x`;
        benchmarkElements.benchmarkModelUsed.textContent = result.model.charAt(0).toUpperCase() + result.model.slice(1);
        
        // Calculate rating based on RTF
        let rating, ratingColor, summary;
        if (result.rtf < 0.3) {
          rating = '⚡ Excellent';
          ratingColor = 'text-green-500';
          summary = `Your system processes audio ${(1/result.rtf).toFixed(1)}x faster than real-time! This is excellent performance. You can comfortably use larger models for better accuracy.`;
        } else if (result.rtf < 0.6) {
          rating = '🚀 Very Good';
          ratingColor = 'text-green-400';
          summary = `Your system processes audio ${(1/result.rtf).toFixed(1)}x faster than real-time. Great performance! You can use medium-sized models without significant delays.`;
        } else if (result.rtf < 1.0) {
          rating = '✓ Good';
          ratingColor = 'text-blue-500';
          summary = `Your system processes audio ${(1/result.rtf).toFixed(1)}x faster than real-time. Solid performance for most use cases.`;
        } else if (result.rtf < 2.0) {
          rating = '⏱ Fair';
          ratingColor = 'text-yellow-500';
          summary = `Your system takes ${result.rtf.toFixed(1)}x the audio duration to process. Consider using smaller models like 'base' or 'small' for faster results.`;
        } else {
          rating = '🐢 Slow';
          ratingColor = 'text-orange-500';
          summary = `Your system takes ${result.rtf.toFixed(1)}x the audio duration to process. Recommend using the 'base' model and enabling 'Fast Mode' for better performance.`;
        }
        
        benchmarkElements.benchmarkRating.textContent = rating;
        benchmarkElements.benchmarkRating.className = `text-lg font-bold ${ratingColor}`;
        benchmarkElements.benchmarkSummary.textContent = summary;
        
      } else {
        // Show error
        benchmarkElements.benchmarkResults.classList.remove('hidden');
        benchmarkElements.benchmarkResults.innerHTML = `
          <div class="flex items-center gap-2 mb-3">
            <span class="material-symbols-outlined text-red-500">error</span>
            <span class="text-sm font-medium text-red-600 dark:text-red-400">Benchmark Failed</span>
          </div>
          <div class="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-800">
            <p class="text-xs text-red-800 dark:text-red-300">${result.error || 'Unknown error occurred'}</p>
          </div>
        `;
      }
      
    } catch (error) {
      console.error('Benchmark error:', error);
      benchmarkElements.benchmarkProgress.classList.add('hidden');
      benchmarkElements.benchmarkResults.classList.remove('hidden');
      benchmarkElements.benchmarkResults.innerHTML = `
        <div class="flex items-center gap-2 mb-3">
          <span class="material-symbols-outlined text-red-500">error</span>
          <span class="text-sm font-medium text-red-600 dark:text-red-400">Benchmark Error</span>
        </div>
        <div class="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-800">
          <p class="text-xs text-red-800 dark:text-red-300">${error.message || 'Unknown error occurred'}</p>
        </div>
      `;
    } finally {
      // Reset button
      benchmarkElements.runBenchmarkBtn.disabled = false;
      benchmarkElements.runBenchmarkBtn.innerHTML = `
        <span class="material-symbols-outlined" style="font-size: 20px;">play_arrow</span>
        <span>Run Benchmark</span>
      `;
      
      // Remove progress listener
      window.electronAPI.removeBenchmarkProgressListener();
    }
  });
}

// Initialize
updateSpeakerNameInputs();

// Load model status on startup and update dropdown
(async () => {
  try {
    const modelsInfo = await window.electronAPI.getWhisperModels();
    if (modelsInfo && Array.isArray(modelsInfo)) {
      modelsInfo.forEach(model => {
        // Store Whisper models with type prefix
        const modelKey = `whisper:${model.name.toLowerCase()}`;
        state.downloadedModels.set(modelKey, true);
        // Also add normalized names for whisper mode
        if (model.name === 'large-v2' || model.name === 'large-v3') {
          state.downloadedModels.set('whisper:large', true);
        }
      });
    }
    // Update model size dropdown with status
    if (elements.transcriptionMode && elements.modelSelect) {
      updateModelSizeOptions(elements.transcriptionMode.value);
    }
  } catch (error) {
    console.error('Error loading model status on startup:', error);
  }
})();



