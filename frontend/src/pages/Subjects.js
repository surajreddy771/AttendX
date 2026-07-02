/**
 * subjects.js — Semester & department-aware subject mapping
 *
 * Semester is determined by the current month:
 *   July–December  → ODD  semesters (1,3,5,7)
 *   January–June   → EVEN semesters (2,4,6,8)
 *
 * 1st Year shares common subjects across all departments.
 * 2nd–4th Year subjects are department-specific.
 */

// ── Semester resolution ───────────────────────────────────────────────────────
export function getCurrentSemester(year) {
  const month = new Date().getMonth() + 1; // 1-12
  const isOdd = month >= 7 && month <= 12;
  const map = {
    "1st Year": isOdd ? "1st" : "2nd",
    "2nd Year": isOdd ? "3rd" : "4th",
    "3rd Year": isOdd ? "5th" : "6th",
    "4th Year": isOdd ? "7th" : "8th",
  };
  return map[year] || (isOdd ? "1st" : "2nd");
}

// ── Subject definitions ───────────────────────────────────────────────────────
// Format: { name, total (expected classes per semester) }

const SUBJECTS = {

  // ── 1st Year — Common across all departments ────────────────────────────────
  "1st Year": {
    "1st": [                                              // July–December
      { name: "Engineering Mathematics I",   total: 45 },
      { name: "Engineering Physics",          total: 40 },
      { name: "Engineering Chemistry",        total: 40 },
      { name: "Programming in C",             total: 45 },
      { name: "Engineering Graphics",         total: 35 },
    ],
    "2nd": [                                              // January–June
      { name: "Engineering Mathematics II",  total: 45 },
      { name: "Engineering Physics Lab",      total: 30 },
      { name: "Engineering Chemistry Lab",    total: 30 },
      { name: "Data Structures",              total: 45 },
      { name: "Environmental Science",        total: 35 },
    ],
  },

  // ── 2nd Year ─────────────────────────────────────────────────────────────────
  "2nd Year": {
    // 3rd Semester (July–December)
    "3rd": {
      CSE:        ["Discrete Mathematics", "Digital Logic Design", "Data Structures", "Computer Organization", "OOP with Java"],
      AIML:       ["Discrete Mathematics", "Digital Logic Design", "Data Structures", "Probability & Statistics", "Python Programming"],
      ECE:        ["Signals & Systems", "Electronic Devices", "Network Analysis", "Electromagnetic Theory", "Digital Electronics"],
      EEE:        ["Electrical Machines I", "Network Theory", "Signals & Systems", "Electromagnetic Fields", "Measurements & Instruments"],
      Mechanical: ["Engineering Thermodynamics", "Fluid Mechanics", "Material Science", "Manufacturing Processes", "Kinematics of Machinery"],
      Civil:      ["Structural Analysis I", "Fluid Mechanics", "Surveying", "Building Materials", "Environmental Engineering"],
      IT:         ["Discrete Mathematics", "Digital Logic Design", "Data Structures", "Computer Organization", "Web Technologies"],
      CSM:        ["Discrete Mathematics", "Data Structures", "OOP with Java", "Computer Organization", "Probability & Statistics"],
      AIDS:       ["Discrete Mathematics", "Data Structures", "Statistics for AI", "Python Programming", "Linear Algebra"],
      Chemical:   ["Chemical Engineering Thermodynamics", "Fluid Mechanics", "Heat Transfer", "Material Balances", "Organic Chemistry"],
      _default:   ["Discrete Mathematics", "Digital Logic Design", "Data Structures", "Computer Organization", "OOP"],
    },
    // 4th Semester (January–June)
    "4th": {
      CSE:        ["Design & Analysis of Algorithms", "Operating Systems", "Database Management Systems", "Computer Networks", "Software Engineering"],
      AIML:       ["Design & Analysis of Algorithms", "Machine Learning Basics", "Database Management Systems", "Computer Networks", "Statistics & Probability"],
      ECE:        ["Analog Circuits", "Digital Communication", "Microprocessors", "Control Systems", "VLSI Design"],
      EEE:        ["Electrical Machines II", "Power Systems I", "Control Systems", "Power Electronics", "Microcontrollers"],
      Mechanical: ["Machine Design", "Heat Transfer", "Theory of Machines", "Industrial Engineering", "Metrology"],
      Civil:      ["Structural Analysis II", "Geotechnical Engineering", "Transportation Engineering", "Hydraulics", "Concrete Technology"],
      IT:         ["Design & Analysis of Algorithms", "Operating Systems", "Database Management Systems", "Computer Networks", "Object Oriented Programming"],
      CSM:        ["Design & Analysis of Algorithms", "Operating Systems", "DBMS", "Computer Networks", "Python for Data Science"],
      AIDS:       ["Machine Learning", "Database Systems", "Algorithms", "Computer Networks", "Data Visualization"],
      Chemical:   ["Mass Transfer", "Reaction Engineering", "Process Dynamics", "Separation Processes", "Chemical Process Equipment"],
      _default:   ["Algorithms", "Operating Systems", "DBMS", "Computer Networks", "Software Engineering"],
    },
  },

  // ── 3rd Year ─────────────────────────────────────────────────────────────────
  "3rd Year": {
    // 5th Semester (July–December)
    "5th": {
      CSE:        ["Compiler Design", "Computer Graphics", "Cryptography & Network Security", "Machine Learning", "Cloud Computing"],
      AIML:       ["Deep Learning", "Natural Language Processing", "Computer Vision", "Reinforcement Learning", "Big Data Analytics"],
      ECE:        ["Wireless Communication", "Embedded Systems", "Signal Processing", "Optical Communication", "Antenna Theory"],
      EEE:        ["Power Systems II", "High Voltage Engineering", "Switchgear & Protection", "Electric Drives", "Renewable Energy"],
      Mechanical: ["Finite Element Analysis", "Refrigeration & AC", "Automotive Engineering", "Operations Research", "CNC Programming"],
      Civil:      ["Design of Steel Structures", "Environmental Engineering II", "Irrigation Engineering", "Foundation Engineering", "Town Planning"],
      IT:         ["Compiler Design", "Cloud Computing", "Network Security", "Data Warehousing", "Mobile Application Dev"],
      CSM:        ["Machine Learning", "Big Data Analytics", "Cloud Computing", "Network Security", "NoSQL Databases"],
      AIDS:       ["Deep Learning", "Computer Vision", "NLP", "Cloud for AI", "Ethics in AI"],
      Chemical:   ["Process Control", "Chemical Reaction Engineering II", "Petroleum Technology", "Biochemical Engineering", "Plant Design"],
      _default:   ["Compiler Design", "Machine Learning", "Cloud Computing", "Network Security", "Mobile Dev"],
    },
    // 6th Semester (January–June)
    "6th": {
      CSE:        ["Distributed Systems", "Information Retrieval", "Blockchain Technology", "Internet of Things", "Software Testing"],
      AIML:       ["Generative AI", "Edge Computing", "AI for Healthcare", "Autonomous Systems", "MLOps"],
      ECE:        ["5G Technologies", "RF Circuit Design", "Digital Image Processing", "Satellite Communication", "Nanoelectronics"],
      EEE:        ["Smart Grid Technology", "Electric Vehicle Technology", "FACTS Devices", "Power Quality", "Industrial Automation"],
      Mechanical: ["Robotics", "Rapid Prototyping", "Vibration Analysis", "Product Design", "Six Sigma"],
      Civil:      ["Bridge Engineering", "Remote Sensing & GIS", "Coastal Engineering", "Project Management", "Earthquake Engineering"],
      IT:         ["Distributed Systems", "Blockchain", "IoT Applications", "DevOps", "Software Testing"],
      CSM:        ["Deep Learning", "Data Science Capstone", "Distributed Systems", "Blockchain", "DevOps"],
      AIDS:       ["Advanced ML", "AI Systems Design", "Time Series Analysis", "Federated Learning", "AI Project"],
      Chemical:   ["Polymer Technology", "Safety & Hazard Analysis", "Environmental Control", "Catalysis", "Project Work"],
      _default:   ["Distributed Systems", "IoT", "Blockchain", "DevOps", "Software Testing"],
    },
  },

  // ── 4th Year ─────────────────────────────────────────────────────────────────
  "4th Year": {
    // 7th Semester (July–December)
    "7th": {
      CSE:        ["High Performance Computing", "Advanced DBMS", "Cyber Security", "Research Methodology", "Major Project I"],
      AIML:       ["Advanced Deep Learning", "AI in Robotics", "Explainable AI", "Research Methodology", "Major Project I"],
      ECE:        ["Radar & Navigation Systems", "Advanced VLSI", "Cognitive Radio", "Research Methodology", "Major Project I"],
      EEE:        ["Advanced Power Systems", "Flexible AC Transmission", "SCADA Systems", "Research Methodology", "Major Project I"],
      Mechanical: ["Advanced Manufacturing", "Composite Materials", "Additive Manufacturing", "Research Methodology", "Major Project I"],
      Civil:      ["Advanced Concrete", "Construction Management", "Urban Planning", "Research Methodology", "Major Project I"],
      IT:         ["Advanced Cloud", "Security Engineering", "Enterprise Architecture", "Research Methodology", "Major Project I"],
      CSM:        ["Advanced Analytics", "Enterprise ML", "Quantum Computing Intro", "Research Methodology", "Major Project I"],
      AIDS:       ["AGI Concepts", "Production ML Systems", "AI Ethics & Law", "Research Methodology", "Major Project I"],
      Chemical:   ["Advanced Process Design", "Green Chemistry", "Pharmaceutical Tech", "Research Methodology", "Major Project I"],
      _default:   ["Advanced Topics", "Cyber Security", "Research Methodology", "Major Project I", "Elective"],
    },
    // 8th Semester (January–June)
    "8th": {
      CSE:        ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      AIML:       ["Major Project II", "AI Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      ECE:        ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      EEE:        ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      Mechanical: ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      Civil:      ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      IT:         ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      CSM:        ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      AIDS:       ["Major Project II", "AI Venture", "Internship", "Technical Seminar", "Elective IV"],
      Chemical:   ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
      _default:   ["Major Project II", "Entrepreneurship", "Internship", "Technical Seminar", "Elective IV"],
    },
  },
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns array of { name, total, attended } for a student.
 * @param {string} year       e.g. "2nd Year"
 * @param {string} department e.g. "CSE"
 * @param {string} [sem]      override semester; defaults to current month-based sem
 */
export function getSubjects(year, department = "CSE", sem = null) {
  const semester = sem || getCurrentSemester(year);

  if (year === "1st Year") {
    const list = SUBJECTS["1st Year"][semester] || SUBJECTS["1st Year"]["1st"];
    return list.map(s => ({ ...s, attended: 0 }));
  }

  const yearData = SUBJECTS[year];
  if (!yearData) return [];

  const semData = yearData[semester];
  if (!semData) return [];

  // Department-specific subjects, fall back to _default
  const names = semData[department] || semData._default || [];
  return names.map(name => ({ name, total: 40, attended: 0 }));
}

export default getSubjects;