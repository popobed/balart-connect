'use strict';

const departments = {
  direction: {
    id: 'direction',
    name: 'Direction Générale',
    description: 'Stratégie, partenariats et opérations',
    email: 'luckensansyb@gmail.com',
  },
  support: {
    id: 'support',
    name: 'Téléconsultation & Support 24/7',
    description: 'Appels, forfaits et assistance client',
    email: 'Robotmindlabs@gmail.com',
  },
  ingenierie: {
    id: 'ingenierie',
    name: 'Ingénierie & Sécurité',
    description: 'Architecture et sécurité de la plateforme',
    email: 'neuroboticslabs@gmail.com',
  },
  recrutement: {
    id: 'recrutement',
    name: 'Recrutement & Académie',
    description: 'Rejoindre l’équipe ou proposer une formation',
    email: 'geniusalgorithm35@gmail.com',
  },
};

const team = [
  {
    name: 'Ansy Luckens Brizard',
    title: 'Fondateur & PDG (CEO) | Directeur des Opérations BPO & Interprétation OPI/VRI (EN/FR/HT)',
    department: 'direction',
    linkedin: 'https://www.linkedin.com/in/brizard-luckens-8309bb30a/',
    impact: 'Il fait avancer des opérations conçues autour des personnes et de leurs échanges.',
  },
  {
    name: 'Mulet Obed',
    title: 'Systems & Core Software Engineer | C11, Rust & Cyber-Defensive Architectures (Co-Architecte de la plateforme)',
    department: 'ingenierie',
    linkedin: 'https://www.linkedin.com/in/mulet-obed',
    impact: 'Il bâtit les systèmes qui rendent les opérations mesurables et résilientes.',
  },
  {
    name: 'Sylvain Jhammy',
    title: 'Enterprise & Solutions Architect (Co-Architecte de la plateforme)',
    department: 'ingenierie',
    linkedin: 'https://www.linkedin.com/in/jhammy-sylvain-theabsolutelygoat-prime/',
    impact: 'Il relie les besoins d’entreprise à des solutions techniques cohérentes.',
  },
];

module.exports = Object.freeze({
  company: Object.freeze({
    name: "Bal'Art Connect",
    slogan: 'Fini les malentendus.',
    baseline: 'Interprétation, service client et téléconsultation en créole, français et anglais, 24h/24.',
    whatsappBusiness: '+509 3532-1755',
    whatsappUrl: 'https://wa.me/50935321755',
    publicPhone: '+509 3532-1755',
    address: 'MEYOTTE 35, Rue Corlette, Pétion-Ville, Haïti',
    hours: 'Ouvert 24h/24, 7j/7',
    domain: '',
    social: Object.freeze({ facebook: '', linkedin: '', instagram: '', x: '' }),
  }),
  legal: Object.freeze({
    registered: true,
    companyName: "Bal'Art Connect",
    registrationNumber: 'Communiqué sur demande auprès de la Direction générale.',
    callRecording: true,
    retentionPeriod: 'La durée varie selon la catégorie de données, la finalité du traitement et les obligations légales applicables.',
  }),
  departments: Object.freeze(departments),
  team: Object.freeze(team),
  plans: Object.freeze([
    Object.freeze({ id: 'decouverte', name: 'Découverte', minutes: 10, priceHtg: 250, description: 'Pour une question rapide ou un premier échange.' }),
    Object.freeze({ id: 'standard', name: 'Standard', minutes: 20, priceHtg: 450, description: 'Le bon équilibre pour un échange approfondi.', recommended: true }),
    Object.freeze({ id: 'pro', name: 'Pro', minutes: 30, priceHtg: 650, description: 'Une session plus longue pour les dossiers complexes.' }),
  ]),
  services: Object.freeze([
    'Interprétation médicale',
    'Interprétation juridique',
    'Interprétation téléphonique (OPI)',
    'Interprétation vidéo (VRI)',
    'Service client externalisé',
    'Téléconsultation',
    'Formation des interprètes',
    'Formation au service client',
    'Enregistrement des appels pour le contrôle qualité',
  ]),
});
