/** Modelo Sequelize de semestres (Mapeado a tm_semes). */
module.exports = (sequelize, DataTypes) => {
  const Semester = sequelize.define('Semester', {
    id_semester: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      field: 'semes_id',
    },
    name_semester: {
      type: DataTypes.STRING(30),
      allowNull: false,
      field: 'semes_nm',
    },
    number_semester: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'semes_nr',
    },
    type_term: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'Semestre',
      field: 'semes_tp',
    },
  }, {
    tableName: 'tm_semes',
    timestamps: false,
    indexes: [
      {
        unique: true,
        fields: ['semes_nr', 'semes_tp'],
      },
    ],
  });

  return Semester;
};