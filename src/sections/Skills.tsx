const SKILLS = [
  { name: "AI/ML Frameworks", technologies: ["TensorFlow", "PyTorch", "Keras", "Scikit-learn", "OpenCV", "Hugging Face"] },
  { name: "ML Libraries", technologies: ["NumPy", "Pandas", "Matplotlib", "Seaborn", "NLTK", "SpaCy"] },
  { name: "Databases", technologies: ["PostgreSQL", "MongoDB", "MySQL", "Vector DB", "Redis"] },
  { name: "APIs & Tools", technologies: ["REST APIs", "FastAPI", "Flask", "GraphQL", "MLflow", "Jupyter"] },
];

const Skills = () => (
  <ul className="credits">
    {SKILLS.map(({ name, technologies }) => (
      <li key={name}>
        <div className="role"><h3>{name}</h3></div>
        <ul className="names">
          {technologies.map((technology) => <li key={technology}>{technology}</li>)}
        </ul>
      </li>
    ))}
  </ul>
);

export default Skills;
